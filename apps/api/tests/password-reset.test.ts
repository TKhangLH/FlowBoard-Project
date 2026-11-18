import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createPasswordReset, INVALID_RESET_MESSAGE } from '../src/password-reset/service.js';
import type { PasswordResetRepository, ResetRecord } from '../src/password-reset/contracts.js';
import { digest } from '../src/tokens.js';

function setup() {
  let time = new Date('2026-11-17T00:00:00Z');
  const token = randomBytes(32).toString('base64url');
  const record: ResetRecord = { userId: 'synthetic-user', expiresAt: new Date(time.getTime() + 1200000), usedAt: null, revokedAt: null };
  const repo: PasswordResetRepository = {
    quota: vi.fn(async () => 0), issue: vi.fn(async () => {}),
    find: vi.fn(async () => record), reset: vi.fn(async () => true),
  };
  const passwords = { hash: vi.fn(async () => 'synthetic-hash'), verify: vi.fn(async () => false) };
  const service = createPasswordReset(repo, passwords, () => time);
  return { service, repo, passwords, record, token, advance: (ms: number) => { time = new Date(time.getTime() + ms); } };
}

describe('PBI-042 password reset business rules', () => {
  it('normalizes email before quota; generates 32 random bytes and a 20 minute expiry', async () => {
    const f = setup();
    await f.service.forgot('  SYNTHETIC@example.invalid ');
    expect(f.repo.quota).toHaveBeenCalledWith(digest('synthetic@example.invalid'), expect.any(Date));
    const [email, command] = vi.mocked(f.repo.issue).mock.calls[0];
    expect(email).toBe('synthetic@example.invalid');
    expect(Buffer.from(command.token, 'base64url')).toHaveLength(32);
    expect(command.tokenHash).toBe(digest(command.token));
    expect(command.expiresAt.getTime() - command.createdAt.getTime()).toBe(1200000);
    expect(vi.mocked(f.repo.quota).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(f.repo.issue).mock.invocationCallOrder[0]);
  });
  it('rejects quota before user lookup and exposes retry-after', async () => {
    const f = setup(); vi.mocked(f.repo.quota).mockResolvedValue(899);
    await expect(f.service.forgot('synthetic@example.invalid')).rejects.toMatchObject({ status: 429, retryAfter: 899 });
    expect(f.repo.issue).not.toHaveBeenCalled();
  });
  it('hides issue/enqueue failures and emits only a safe event', async () => {
    const f = setup(); vi.mocked(f.repo.issue).mockRejectedValue(new Error('synthetic private detail'));
    const log = vi.fn(); const service = createPasswordReset(f.repo, f.passwords, () => new Date(), log);
    await expect(service.forgot('synthetic@example.invalid')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('password_reset_issue_failed');
  });
  it.each(['missing', 'expired', 'used', 'revoked', 'malformed'] as const)('rejects %s token without hashing password', async kind => {
    const f = setup();
    if (kind === 'missing') vi.mocked(f.repo.find).mockResolvedValue(undefined);
    if (kind === 'expired') f.advance(1200000);
    if (kind === 'used') f.record.usedAt = new Date();
    if (kind === 'revoked') f.record.revokedAt = new Date();
    await expect(f.service.reset(kind === 'malformed' ? 'invalid_token' : f.token, 'synthetic input')).rejects.toMatchObject({ status: 400, message: INVALID_RESET_MESSAGE });
    expect(f.passwords.hash).not.toHaveBeenCalled();
    expect(f.repo.reset).not.toHaveBeenCalled();
  });
  it('hashes password and revalidates token inside the repository transaction', async () => {
    const f = setup(); await f.service.reset(f.token, 'synthetic input');
    expect(f.repo.reset).toHaveBeenCalledWith(digest(f.token), f.record.userId, 'synthetic-hash', expect.any(Function));
    vi.mocked(f.repo.reset).mockResolvedValue(false);
    await expect(f.service.reset(f.token, 'synthetic input')).rejects.toMatchObject({ message: INVALID_RESET_MESSAGE });
  });
});
