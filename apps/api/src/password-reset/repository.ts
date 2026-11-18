import type { Pool, PoolClient } from 'pg';
import type { EmailConfig } from '../email/config.js';
import { createEmailQueue } from '../email/queue.js';
import { createEmailService } from '../email/service.js';
import type { PasswordResetRepository, ResetRecord } from './contracts.js';

export function createPasswordResetRepository(pool: Pool, emailConfig: EmailConfig): PasswordResetRepository {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  return {
    async quota(identifierHash, now) {
      // ON CONFLICT serializes all instances, including requests for absent accounts.
      // Denied requests do not extend the window. Quota commits before lookup/email work.
      const { rows } = await pool.query(`INSERT INTO password_reset_limits (identifier_hash,window_started_at,request_count)
        VALUES ($1,$2,1) ON CONFLICT (identifier_hash) DO UPDATE SET
        request_count = CASE WHEN password_reset_limits.window_started_at + interval '15 minutes' <= $2
          THEN 1 ELSE LEAST(password_reset_limits.request_count + 1,4) END,
        window_started_at = CASE WHEN password_reset_limits.window_started_at + interval '15 minutes' <= $2
          THEN $2 ELSE password_reset_limits.window_started_at END
        RETURNING request_count, window_started_at`, [identifierHash, now]);
      return rows[0].request_count <= 3 ? 0
        : Math.max(1, Math.ceil((rows[0].window_started_at.getTime() + 900000 - now.getTime()) / 1000));
    },
    async issue(email, command) {
      await transaction(async client => {
        const { rows } = await client.query(`SELECT id, email_verified_at, password_hash FROM users
          WHERE lower(btrim(email))=$1 FOR UPDATE`, [email]);
        const user = rows[0];
        if (!user?.email_verified_at || !user.password_hash) return;
        await client.query(`UPDATE password_reset_tokens SET revoked_at=$2
          WHERE user_id=$1 AND used_at IS NULL AND revoked_at IS NULL`, [user.id, command.createdAt]);
        await client.query(`INSERT INTO password_reset_tokens (id,user_id,token_hash,created_at,expires_at)
          VALUES ($1,$2,$3,$4,$5)`, [command.id, user.id, command.tokenHash, command.createdAt, command.expiresAt]);
        const service = createEmailService(createEmailQueue(client, emailConfig), emailConfig);
        await service.enqueue({ type: 'reset_password', recipient: email, token: command.token,
          expiresAt: command.expiresAt, idempotencyKey: `reset_password:${command.id}` });
      });
    },
    async find(tokenHash) {
      const { rows } = await pool.query<ResetRecord>(`SELECT user_id AS "userId", expires_at AS "expiresAt",
        used_at AS "usedAt", revoked_at AS "revokedAt" FROM password_reset_tokens WHERE token_hash=$1`, [tokenHash]);
      return rows[0];
    },
    async reset(tokenHash, userId, passwordHash, now) {
      return transaction(async client => {
        // Same order as refresh/logout and login's user lock: user, then child token.
        if (!(await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId])).rowCount) return false;
        const { rows } = await client.query(`SELECT used_at,revoked_at,expires_at FROM password_reset_tokens
          WHERE token_hash=$1 AND user_id=$2 FOR UPDATE`, [tokenHash, userId]);
        const time = now(); const token = rows[0];
        if (!token || token.used_at || token.revoked_at || token.expires_at <= time) return false;
        await client.query('UPDATE users SET password_hash=$2,auth_version=auth_version+1,updated_at=$3 WHERE id=$1', [userId, passwordHash, time]);
        await client.query('UPDATE password_reset_tokens SET used_at=$2 WHERE token_hash=$1', [tokenHash, time]);
        await client.query('UPDATE refresh_tokens SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL', [userId, time]);
        await client.query(`UPDATE password_reset_tokens SET revoked_at=$2
          WHERE user_id=$1 AND used_at IS NULL AND revoked_at IS NULL`, [userId, time]);
        return true;
      });
    },
  };
}
