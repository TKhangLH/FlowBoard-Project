import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import pg from 'pg';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { emailJobs } from '../src/db/schema.js';
import { createEmailQueue } from '../src/email/queue.js';
import { createEmailService } from '../src/email/service.js';
import { EmailWorker } from '../src/email/worker.js';
import { requirePbi041Database } from './pbi041-disposable-guard.js';
import { command, emailConfig } from './email.fixture.js';

// Only the dedicated launcher may opt in. Never fall back to DATABASE_URL or .env.
describe.skipIf(process.env.PBI041_ALLOW_DISPOSABLE !== 'true')('email queue — real disposable PostgreSQL', () => {
  let pool: pg.Pool;
  const config = emailConfig({ MAIL_QUEUE_BATCH_SIZE: '1' });
  let queue: ReturnType<typeof createEmailQueue>;
  let service: ReturnType<typeof createEmailService>;
  beforeAll(async () => {
    const guarded = requirePbi041Database(process.env);
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false, max: 5,
      connectionTimeoutMillis: 3000, options: '-c statement_timeout=10000 -c lock_timeout=3000' });
    expect((await pool.query('SELECT run_id FROM pbi041_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }]);
    expect((await pool.query("SELECT current_setting('cluster_name') AS cluster")).rows[0].cluster)
      .toBe(`flowboard_pbi041_${guarded.runId}`);
    // Marker and exact disposable cluster identity pass before executing any mutation.
    const sql = await readFile(new URL('../drizzle/0007_email_jobs.sql', import.meta.url), 'utf8');
    const client = await pool.connect();
    try { await client.query('BEGIN'); await client.query(sql); await client.query('COMMIT'); }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    queue = createEmailQueue(pool, config); service = createEmailService(queue, config);
  });
  beforeEach(async () => { await pool.query('DELETE FROM email_jobs'); });
  afterAll(async () => { await pool?.end(); });

  it('migration matches Drizzle column, check and index names', async () => {
    const meta = getTableConfig(emailJobs);
    const columns = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='email_jobs'")).rows;
    expect(columns.map(row => row.column_name).sort()).toEqual(meta.columns.map(column => column.name).sort());
    const checks = (await pool.query("SELECT conname FROM pg_constraint WHERE conrelid='email_jobs'::regclass AND contype='c'")).rows;
    expect(checks.map(row => row.conname).sort()).toEqual(meta.checks.map(check => check.name).sort());
    const indexes = (await pool.query("SELECT indexname FROM pg_indexes WHERE tablename='email_jobs' AND indexname <> 'email_jobs_pkey'")).rows;
    expect(indexes.map(row => row.indexname).sort()).toEqual(meta.indexes.map(index => index.config.name).sort());
  });
  it('deduplicates concurrent enqueue at the database unique constraint', async () => {
    const results = await Promise.all([service.enqueue(command()), service.enqueue(command())]);
    expect(results[0]).toEqual(results[1]);
    const { rows } = await pool.query('SELECT status, payload_ciphertext FROM email_jobs');
    expect(rows).toHaveLength(1); expect(rows[0].status).toBe('pending');
    expect(rows[0].payload_ciphertext).not.toContain('synthetic-token');
  });
  it('only one of two concurrent consumers claims the job', async () => {
    await service.enqueue(command());
    const claims = await Promise.all([queue.claim(randomUUID(), config.leaseMs), queue.claim(randomUUID(), config.leaseMs)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(claims.find(Boolean)!.attempts).toBe(1);
  });
  it('skips rows locked by another transaction', async () => {
    await service.enqueue(command()); const client = await pool.connect();
    try {
      await client.query('BEGIN'); await client.query('SELECT id FROM email_jobs FOR UPDATE');
      expect(await queue.claim(randomUUID(), config.leaseMs)).toBeNull();
    } finally { await client.query('ROLLBACK'); client.release(); }
    expect(await queue.claim(randomUUID(), config.leaseMs)).not.toBeNull();
  });
  it('recovers an expired lease with backoff and fences stale completion', async () => {
    await service.enqueue(command()); const old = (await queue.claim(randomUUID(), config.leaseMs))!;
    await pool.query("UPDATE email_jobs SET locked_until = now() - interval '1 second'");
    expect((await queue.maintain()).recovered).toBe(1);
    expect(await queue.finish(old, { status: 'sent', code: null })).toBe(false);
    expect(await queue.claim(randomUUID(), config.leaseMs)).toBeNull();
    await pool.query('UPDATE email_jobs SET next_attempt_at = now()');
    const fresh = (await createEmailQueue(pool, config).claim(randomUUID(), config.leaseMs))!;
    expect(fresh.id).toBe(old.id); expect(fresh.attempts).toBe(2);
    expect(await queue.finish(old, { status: 'failed', code: 'SMTP_PERMANENT' })).toBe(false);
    expect(await queue.finish(fresh, { status: 'sent', code: null })).toBe(true);
    expect((await pool.query('SELECT payload_ciphertext, status FROM email_jobs')).rows)
      .toEqual([{ payload_ciphertext: null, status: 'sent' }]);
  });
  it('expires jobs without SMTP and scrubs exhausted crashed jobs', async () => {
    await service.enqueue(command());
    await pool.query("UPDATE email_jobs SET created_at = now() - interval '1 hour', expires_at = now() - interval '1 second'");
    const send = vi.fn(); const worker = new EmailWorker(queue, { send, close: vi.fn() }, config);
    await worker.runOnce(); expect(send).not.toHaveBeenCalled();
    expect((await pool.query('SELECT status, last_error_code, payload_ciphertext FROM email_jobs')).rows)
      .toEqual([{ status: 'failed', last_error_code: 'EXPIRED', payload_ciphertext: null }]);
    await service.enqueue(command({ idempotencyKey: 'other-event' }));
    await queue.claim(randomUUID(), config.leaseMs);
    await pool.query("UPDATE email_jobs SET attempts = max_attempts, locked_until = now() - interval '1 second' WHERE status = 'processing'");
    await queue.maintain();
    expect((await pool.query("SELECT last_error_code FROM email_jobs WHERE idempotency_key='other-event'")).rows[0].last_error_code)
      .toBe('ATTEMPTS_EXHAUSTED');
  });
  it('does not retain a database lock while SMTP is running', async () => {
    await service.enqueue(command());
    const sender = { close: vi.fn(), send: vi.fn(async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        expect((await client.query('SELECT id FROM email_jobs FOR UPDATE NOWAIT')).rows).toHaveLength(1);
      } finally { await client.query('ROLLBACK'); client.release(); }
    }) };
    await new EmailWorker(queue, sender, config).runOnce();
    expect(sender.send).toHaveBeenCalledOnce();
    expect((await pool.query('SELECT status FROM email_jobs')).rows[0].status).toBe('sent');
  });
  it('bounds cleanup and keeps recent terminal idempotency keys', async () => {
    for (let n = 0; n < 3; n++) {
      await service.enqueue(command({ idempotencyKey: `event-${n}` }));
      const job = (await queue.claim(randomUUID(), config.leaseMs))!;
      await queue.finish(job, { status: 'sent', code: null });
    }
    await pool.query("UPDATE email_jobs SET updated_at = now() - interval '30 days' WHERE idempotency_key <> 'event-2'");
    expect((await queue.maintain()).deleted).toBe(1);
    expect((await pool.query('SELECT count(*)::int AS count FROM email_jobs')).rows[0].count).toBe(2);
  });

  it.each(['sent', 'failed'] as const)('persists bounded retry schedule and reaches %s after the second SMTP outcome', async terminal => {
    const retryConfig = { ...config, maxAttempts: 2 };
    const retryQueue = createEmailQueue(pool, retryConfig);
    await createEmailService(retryQueue, retryConfig).enqueue(command());
    const now = new Date();
    const send = vi.fn().mockRejectedValueOnce({ responseCode: 451 });
    if (terminal === 'sent') send.mockResolvedValueOnce(undefined);
    else send.mockRejectedValueOnce({ responseCode: 451 });
    const worker = new EmailWorker(retryQueue, { send, close: vi.fn() }, retryConfig,
      undefined, () => now, () => 0.5);
    await worker.runOnce();
    const first = (await pool.query('SELECT status, attempts, next_attempt_at, last_error_code, payload_ciphertext FROM email_jobs')).rows[0];
    expect(first).toMatchObject({ status: 'pending', attempts: 1, last_error_code: 'SMTP_TEMPORARY' });
    expect(first.next_attempt_at.getTime()).toBe(now.getTime() + 1125);
    expect(first.payload_ciphertext).not.toBeNull();
    await worker.runOnce(); expect(send).toHaveBeenCalledOnce();
    // Advance DB eligibility without sleeping; the persisted schedule above is asserted exactly.
    await pool.query('UPDATE email_jobs SET next_attempt_at = now()');
    await worker.runOnce(); await worker.runOnce();
    expect(send).toHaveBeenCalledTimes(2);
    const last = (await pool.query('SELECT status, attempts, payload_ciphertext, locked_by, locked_until FROM email_jobs')).rows[0];
    expect(last).toEqual({ status: terminal, attempts: 2, payload_ciphertext: null, locked_by: null, locked_until: null });
    await worker.stop();
  });

  it('recovers the persisted lease after a disposable consumer process is killed after claim', async () => {
    const accepted = await service.enqueue(command());
    const env: NodeJS.ProcessEnv = { NODE_ENV: 'test' };
    for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP',
      'PBI041_ALLOW_DISPOSABLE', 'PBI041_DISPOSABLE_ID', 'PBI041_TEST_DATABASE_URL']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./email.crash.fixture.ts', import.meta.url))],
      { cwd: process.cwd(), env, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const exited = new Promise<void>(resolve => { child.once('exit', () => resolve()); });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Disposable consumer did not claim in time')), 10000);
        child.once('message', message => {
          clearTimeout(timer);
          const data = message as { event?: string; id?: string };
          if (data.event === 'claimed' && data.id === accepted.jobId) resolve();
          else reject(new Error('Unexpected disposable consumer message'));
        });
        child.once('error', () => { clearTimeout(timer); reject(new Error('Disposable consumer launch failed')); });
        child.once('exit', () => { clearTimeout(timer); reject(new Error('Disposable consumer exited before claim')); });
      });
      expect((await pool.query('SELECT status, attempts FROM email_jobs')).rows[0]).toEqual({ status: 'processing', attempts: 1 });
      child.kill('SIGKILL'); await exited;
      // Fast-forward the lease in this disposable DB; do not wait the production 90-second lease.
      await pool.query("UPDATE email_jobs SET locked_until = now() - interval '1 second'");
      expect((await queue.maintain()).recovered).toBe(1);
      await pool.query('UPDATE email_jobs SET next_attempt_at = now()');
      const send = vi.fn().mockResolvedValue(undefined);
      const restarted = new EmailWorker(createEmailQueue(pool, config), { send, close: vi.fn() }, config);
      await restarted.runOnce(); await restarted.stop();
      expect(send).toHaveBeenCalledOnce();
      expect((await pool.query('SELECT id, status, attempts FROM email_jobs')).rows[0])
        .toEqual({ id: accepted.jobId, status: 'sent', attempts: 2 });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await exited;
    }
  });

  it('TC-04: HTTP test harness returns accepted after DB insert while the SMTP sender is still pending', async () => {
    const app = Fastify();
    let releaseSend!: () => void;
    const send = vi.fn(() => new Promise<void>(resolve => { releaseSend = resolve; }));
    const worker = new EmailWorker(queue, { send, close: vi.fn() }, config);
    let sending: Promise<void> | undefined;
    // Test-only route; this does not add or certify PBI-042/045 business routes.
    app.post('/qa/email', async (_request, reply) => {
      const result = await service.enqueue(command());
      sending = worker.runOnce();
      return reply.code(202).send(result);
    });
    try {
      const response = await app.inject({ method: 'POST', url: '/qa/email' });
      expect(response.statusCode).toBe(202); expect(response.json().status).toBe('accepted');
      await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
      expect((await pool.query('SELECT status FROM email_jobs')).rows[0].status).toBe('processing');
      releaseSend(); await sending;
      expect((await pool.query('SELECT status FROM email_jobs')).rows[0].status).toBe('sent');
    } finally { releaseSend?.(); await worker.stop(); await app.close(); }
  });

  it('TC-12: HTTP error after enqueue leaves a pending job and retry of the event does not duplicate it', async () => {
    const app = Fastify();
    app.patch('/qa/email', async () => {
      await service.enqueue(command());
      throw new Error('Synthetic failure after enqueue');
    });
    try {
      for (let n = 0; n < 2; n++) {
        const response = await app.inject({ method: 'PATCH', url: '/qa/email' });
        expect(response.statusCode).toBe(500); expect(response.json()).not.toHaveProperty('status', 'sent');
        expect(response.body).not.toContain('synthetic-token');
      }
      expect((await pool.query('SELECT status, attempts FROM email_jobs')).rows).toEqual([{ status: 'pending', attempts: 0 }]);
    } finally { await app.close(); }
  });
});
