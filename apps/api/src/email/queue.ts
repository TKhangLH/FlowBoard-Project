import type pg from 'pg';
import type { EmailConfig } from './config.js';
import type { EmailJob, EmailQueue } from './contracts.js';

const projection = `id, job_type AS "type", recipient, payload_ciphertext AS "payloadCiphertext",
  expires_at AS "expiresAt", idempotency_key AS "idempotencyKey", max_attempts AS "maxAttempts",
  status, attempts, locked_by AS "lockedBy"`;

// PoolClient allows both password-reset and invitation jobs to commit atomically.
export function createEmailQueue(pool: Pick<pg.Pool, 'query'>, config: EmailConfig): EmailQueue {
  return {
    async enqueue(job) {
      // The conflict update preserves the original job and its encrypted payload/AAD.
      const result = await pool.query<{ id: string }>(`INSERT INTO email_jobs
        (id, job_type, recipient, payload_ciphertext, expires_at, idempotency_key, max_attempts)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (idempotency_key) DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
        RETURNING id`, [job.id, job.type, job.recipient, job.payloadCiphertext, job.expiresAt, job.idempotencyKey, job.maxAttempts]);
      return result.rows[0].id;
    },
    async claim(owner, leaseMs) {
      // A single statement is a short PostgreSQL transaction: lock + update + commit.
      // No connection/transaction is held by the repository once this returns.
      const result = await pool.query<EmailJob>(`WITH candidate AS (
        SELECT id FROM email_jobs WHERE status = 'pending' AND next_attempt_at <= now()
          AND expires_at > now() AND attempts < max_attempts
        ORDER BY next_attempt_at, created_at, id FOR UPDATE SKIP LOCKED LIMIT 1
      ) UPDATE email_jobs AS j SET status = 'processing', attempts = j.attempts + 1,
        locked_by = $1, locked_until = now() + $2 * interval '1 millisecond', updated_at = now()
        FROM candidate WHERE j.id = candidate.id RETURNING ${projection.split(',').map(column => `j.${column.trim()}`).join(', ')}`,
      [owner, leaseMs]);
      return result.rows[0] ?? null;
    },
    async finish(job, result) {
      const response = await pool.query(`UPDATE email_jobs SET status = $4, last_error_code = $5,
        next_attempt_at = COALESCE($6::timestamptz, next_attempt_at),
        payload_ciphertext = CASE WHEN $4 = 'pending' THEN payload_ciphertext ELSE NULL END,
        sent_at = CASE WHEN $4 = 'sent' THEN now() ELSE sent_at END,
        locked_until = NULL, locked_by = NULL, updated_at = now()
        WHERE id = $1 AND locked_by = $2 AND attempts = $3
          AND status = 'processing' AND locked_until > now() RETURNING id`,
      [job.id, job.lockedBy, job.attempts, result.status, result.code, result.nextAttemptAt ?? null]);
      return response.rowCount === 1;
    },
    async maintain() {
      // Each bounded statement commits independently; active leases are never deleted/recovered.
      const expired = await pool.query(`WITH batch AS (
        SELECT id FROM email_jobs WHERE (status = 'pending' OR (status = 'processing' AND locked_until <= now()))
          AND (expires_at <= now() OR attempts >= max_attempts)
        ORDER BY updated_at, id FOR UPDATE SKIP LOCKED LIMIT $1
      ) UPDATE email_jobs j SET status = 'failed',
        last_error_code = CASE WHEN expires_at <= now() THEN 'EXPIRED' ELSE 'ATTEMPTS_EXHAUSTED' END,
        payload_ciphertext = NULL, locked_until = NULL, locked_by = NULL, updated_at = now()
        FROM batch WHERE j.id = batch.id`, [config.batchSize]);
      const recovered = await pool.query(`WITH batch AS (
        SELECT id FROM email_jobs WHERE status = 'processing' AND locked_until <= now()
          AND expires_at > now() AND attempts < max_attempts
        ORDER BY locked_until, id FOR UPDATE SKIP LOCKED LIMIT $1
      ) UPDATE email_jobs j SET status = 'pending', locked_until = NULL, locked_by = NULL,
        last_error_code = 'LEASE_EXPIRED', updated_at = now(),
        next_attempt_at = now() + LEAST($3::double precision,
          $2::double precision * power(2, LEAST(30, GREATEST(0, attempts - 1))) * (1 + random() * 0.25)) * interval '1 millisecond'
        FROM batch WHERE j.id = batch.id`, [config.batchSize, config.baseDelayMs, config.maxDelayMs]);
      const deleted = await pool.query(`WITH batch AS (
        SELECT id FROM email_jobs WHERE status IN ('sent','failed')
          AND updated_at < now() - $2 * interval '1 millisecond'
        ORDER BY updated_at, id FOR UPDATE SKIP LOCKED LIMIT $1
      ) DELETE FROM email_jobs j USING batch WHERE j.id = batch.id`, [config.batchSize, config.retentionMs]);
      return { expired: expired.rowCount ?? 0, recovered: recovered.rowCount ?? 0, deleted: deleted.rowCount ?? 0 };
    },
  };
}
