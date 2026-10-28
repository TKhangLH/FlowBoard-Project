import { afterEach, describe, expect, it, vi } from 'vitest';
import { startAttemptCleanup } from '../src/attempt-cleanup.js';
import { createAuth } from '../src/auth.js';
import { createTokens, digest } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const time = new Date('2026-10-27T00:00:00Z');
const cutoff = new Date(time.getTime() - 604800000);
function put(repo: MemoryRepository, key: string, updatedAt: Date, lockedUntil: Date | null = null, count = 1) {
  repo.attempts.set(key, { identifierHash: key, updatedAt, lockedUntil, failedLoginCount: count });
}

describe('attempt retention behavior (fake repository, not PostgreSQL locking)', () => {
  it('deletes only stale unlocked/expired rows; preserves exact cutoff, recent and active locks', async () => {
    const repo = new MemoryRepository();
    const old = new Date(cutoff.getTime() - 1);
    put(repo, 'stale', old);
    put(repo, 'expired-lock', old, time, 6);
    put(repo, 'active-lock', old, new Date(time.getTime() + 1000), 6);
    put(repo, 'boundary', cutoff);
    put(repo, 'recent', time);
    expect(await repo.cleanupAttempts(cutoff, time, 500)).toBe(2);
    expect([...repo.attempts.keys()].sort()).toEqual(['active-lock', 'boundary', 'recent']);
  });
  it('limits each batch and eventually drains stale rows over subsequent batches', async () => {
    const repo = new MemoryRepository();
    const old = new Date(cutoff.getTime() - 1);
    for (const key of ['a', 'b', 'c']) put(repo, key, old);
    expect(await repo.cleanupAttempts(cutoff, time, 2)).toBe(2);
    expect(repo.attempts.size).toBe(1);
    expect(await repo.cleanupAttempts(cutoff, time, 2)).toBe(1);
    expect(await repo.cleanupAttempts(cutoff, time, 2)).toBe(0);
  });
  it('does not reset a real user failure counter when its old attempt row is removed', async () => {
    const repo = new MemoryRepository();
    const user = fixtureUser(null);
    user.failedLoginCount = 5;
    repo.users.set(user.id, user);
    put(repo, digest(user.email), new Date(cutoff.getTime() - 1), null, 5);
    expect(await repo.cleanupAttempts(cutoff, time, 500)).toBe(1);
    expect(repo.users.get(user.id)!.failedLoginCount).toBe(5);
    const verify = vi.fn(async () => false);
    const auth = createAuth(repo, { hash: vi.fn(), verify }, createTokens(config(), () => time), config(), () => time);
    await expect(auth.login(user.email, 'synthetic')).rejects.toMatchObject({ status: 429, retryAfter: 900 });
    expect(repo.users.get(user.id)!.failedLoginCount).toBe(6);
  });
  it('starts a new unknown-identifier history only after its stale row is removed', async () => {
    const repo = new MemoryRepository();
    const email = 'absent@example.invalid';
    put(repo, digest(email), new Date(cutoff.getTime() - 1), null, 5);
    await repo.cleanupAttempts(cutoff, time, 500);
    const auth = createAuth(repo, { hash: vi.fn(), verify: vi.fn(async () => false) }, createTokens(config(), () => time), config(), () => time);
    await expect(auth.login(email, 'synthetic')).rejects.toMatchObject({ status: 401 });
    expect(repo.attempts.get(digest(email))!.failedLoginCount).toBe(1);
  });
});

describe('bounded cleanup scheduling', () => {
  it('waits for each configured tick, applies TTL/batch, and stops when closed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(time);
    const repo = new MemoryRepository();
    const cleanup = vi.spyOn(repo, 'cleanupAttempts').mockResolvedValue(3);
    const onDeleted = vi.fn();
    const job = startAttemptCleanup({ repo, config: { ...config(), attemptRetentionSeconds: 60,
      attemptCleanupIntervalSeconds: 10, attemptCleanupBatchSize: 20 }, onDeleted, onError: vi.fn() });
    expect(cleanup).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10000);
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(new Date(time.getTime() - 50000), new Date(time.getTime() + 10000), 20);
    expect(onDeleted).toHaveBeenCalledWith(3);
    await job.stop();
    await vi.advanceTimersByTimeAsync(20000);
    await job.run();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
  it('does not overlap runs and waits for an in-flight batch before stopping', async () => {
    const repo = new MemoryRepository();
    let resolve!: (count: number) => void;
    const cleanup = vi.spyOn(repo, 'cleanupAttempts').mockImplementation(() => new Promise<number>(done => { resolve = done; }));
    const job = startAttemptCleanup({ repo, config: config(), onDeleted: vi.fn(), onError: vi.fn() });
    const first = job.run();
    expect(job.run()).toBe(first);
    await Promise.resolve();
    let stopped = false;
    const stop = job.stop().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    expect(cleanup).toHaveBeenCalledTimes(1);
    resolve(0);
    await stop;
    expect(stopped).toBe(true);
  });
  it('reports failure without forwarding raw DB errors and retries on a later run', async () => {
    const repo = new MemoryRepository();
    const cleanup = vi.spyOn(repo, 'cleanupAttempts').mockRejectedValueOnce(
      new Error('synthetic sensitive DB details', { cause: { code: '42501', query: 'private SQL' } }),
    ).mockResolvedValue(0);
    const onError = vi.fn();
    const onDeleted = vi.fn();
    const job = startAttemptCleanup({ repo, config: config(), onDeleted, onError });
    try {
      await job.run();
      // Callback now receives only the new safe diagnostic contract.
      expect(onError).toHaveBeenCalledExactlyOnceWith({ step: 'cleanup.delete_attempts', code: '42501' });
      expect(onDeleted).not.toHaveBeenCalled();
      await job.run();
      expect(cleanup).toHaveBeenCalledTimes(2);
      expect(onDeleted).toHaveBeenCalledWith(0);
    } finally { await job.stop(); }
  });
});
