import type { Pool, PoolClient } from 'pg';
import type { EmailConfig } from '../email/config.js';
import { createEmailQueue } from '../email/queue.js';
import { createEmailService } from '../email/service.js';
import type { EmailVerificationRecord, EmailVerificationRepository } from './contracts.js';

export function createEmailVerificationRepository(
  pool: Pool,
  emailConfig: EmailConfig,
): EmailVerificationRepository {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async quota(identifierHash, now) {
      const { rows } = await pool.query(
        `INSERT INTO email_verification_limits (identifier_hash, window_started_at, request_count)
         VALUES ($1, $2, 1)
         ON CONFLICT (identifier_hash) DO UPDATE SET
           request_count = CASE
             WHEN email_verification_limits.window_started_at + interval '15 minutes' <= $2
             THEN 1 ELSE LEAST(email_verification_limits.request_count + 1, 4)
           END,
           window_started_at = CASE
             WHEN email_verification_limits.window_started_at + interval '15 minutes' <= $2
             THEN $2 ELSE email_verification_limits.window_started_at
           END
         RETURNING request_count, window_started_at`,
        [identifierHash, now],
      );
      return rows[0].request_count <= 3
        ? 0
        : Math.max(1, Math.ceil((rows[0].window_started_at.getTime() + 900000 - now.getTime()) / 1000));
    },

    async issue(email, command) {
      await transaction(async client => {
        const { rows } = await client.query(
          `SELECT id, email_verified_at FROM users WHERE lower(btrim(email)) = $1 FOR UPDATE`,
          [email],
        );
        const user = rows[0];
        if (!user || user.email_verified_at) return;

        await client.query(
          `UPDATE email_verification_tokens SET revoked_at = $2
           WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
          [user.id, command.createdAt],
        );

        await client.query(
          `INSERT INTO email_verification_tokens (id, user_id, token_hash, created_at, expires_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [command.id, user.id, command.tokenHash, command.createdAt, command.expiresAt],
        );

        const service = createEmailService(createEmailQueue(client, emailConfig), emailConfig);
        await service.enqueue({
          type: 'verify_email',
          recipient: email,
          token: command.token,
          expiresAt: command.expiresAt,
          idempotencyKey: `verify_email:${command.id}`,
        });
      });
    },

    async find(tokenHash) {
      const { rows } = await pool.query<EmailVerificationRecord>(
        `SELECT user_id AS "userId", expires_at AS "expiresAt",
                used_at AS "usedAt", revoked_at AS "revokedAt"
         FROM email_verification_tokens
         WHERE token_hash = $1`,
        [tokenHash],
      );
      return rows[0];
    },

    async findUserEmail(userId) {
      const { rows } = await pool.query<{ email: string }>(
        `SELECT email FROM users WHERE id = $1`,
        [userId],
      );
      return rows[0]?.email ?? null;
    },

    async verify(tokenHash, userId, now) {
      return transaction(async client => {
        if (!(await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId])).rowCount) {
          return false;
        }
        const { rows } = await client.query(
          `SELECT used_at, revoked_at, expires_at
           FROM email_verification_tokens
           WHERE token_hash = $1 AND user_id = $2 FOR UPDATE`,
          [tokenHash, userId],
        );
        const time = now();
        const token = rows[0];
        if (!token || token.used_at || token.revoked_at || token.expires_at <= time) {
          return false;
        }

        await client.query(
          `UPDATE users SET email_verified_at = COALESCE(email_verified_at, $2), updated_at = $2 WHERE id = $1`,
          [userId, time],
        );
        await client.query(
          `UPDATE email_verification_tokens SET used_at = $2 WHERE token_hash = $1`,
          [tokenHash, time],
        );
        await client.query(
          `UPDATE email_verification_tokens SET revoked_at = $2
           WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
          [userId, time],
        );
        return true;
      });
    },
  };
}
