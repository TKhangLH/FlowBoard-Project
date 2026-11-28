import type { Pool } from 'pg';
import type { PushInstallationsRepository } from './contracts.js';

type Queryable = Pick<Pool, 'query'>;

export function createPushInstallationsRepository(pool: Queryable): PushInstallationsRepository {
  return {
    async save(userId, fid) {
      await pool.query(
        `INSERT INTO firebase_push_installations (fid, user_id, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (fid) DO UPDATE SET user_id = EXCLUDED.user_id, updated_at = now()`,
        [fid, userId],
      );
    },

    async removeForUser(userId, fid) {
      await pool.query(
        'DELETE FROM firebase_push_installations WHERE user_id = $1 AND fid = $2',
        [userId, fid],
      );
    },

    async listForUser(userId) {
      const result = await pool.query<{ fid: string }>(
        'SELECT fid FROM firebase_push_installations WHERE user_id = $1',
        [userId],
      );
      return result.rows.map(row => row.fid);
    },

    async remove(fid) {
      await pool.query('DELETE FROM firebase_push_installations WHERE fid = $1', [fid]);
    },
  };
}
