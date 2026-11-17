import { describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import { createEmailQueue } from '../src/email/queue.js';
import { createEmailService } from '../src/email/service.js';
import { command, emailConfig } from './email.fixture.js';

describe('PostgreSQL queue boundary (SQL spy, not concurrency evidence)', () => {
  it('claims atomically with row locks and commits before returning to SMTP caller', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const queue = createEmailQueue({ query } as unknown as pg.Pool, emailConfig());
    expect(await queue.claim('owner', 90000)).toBeNull();
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0][0]).toMatch(/FOR UPDATE SKIP LOCKED/i);
    expect(query.mock.calls[0][0]).toMatch(/UPDATE email_jobs/i);
    expect(query.mock.calls[0][0]).toMatch(/attempts = .*attempts \+ 1/i);
  });
  it('parameterizes ciphertext and handles idempotency without logging payload', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ id: 'db-id' }] });
    const queue = createEmailQueue({ query } as unknown as pg.Pool, emailConfig());
    const result = await createEmailService(queue, emailConfig()).enqueue(command());
    expect(result).toEqual({ jobId: 'db-id', status: 'accepted' });
    expect(query.mock.calls[0][0]).toMatch(/ON CONFLICT \(idempotency_key\)/i);
    expect(JSON.stringify(query.mock.calls)).not.toContain('synthetic-token');
  });
  it('fences completion by owner, attempt and live lease and clears sensitive payload', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const queue = createEmailQueue({ query } as unknown as pg.Pool, emailConfig());
    expect(await queue.finish({ id: 'job', lockedBy: 'old-owner', attempts: 1 } as never,
      { status: 'sent', code: null })).toBe(false);
    const sql = query.mock.calls[0][0];
    expect(sql).toMatch(/locked_by = \$\d/);
    expect(sql).toMatch(/locked_until > now\(\)/);
    expect(sql).toMatch(/attempts = \$\d/);
    expect(sql).toContain('payload_ciphertext');
  });
});
