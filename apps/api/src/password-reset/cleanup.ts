import type { Pool } from 'pg';

/** Retain token history seven days after expiry; quota rows one day after their window began. */
export async function cleanupPasswordReset(pool: Pick<Pool, 'query'>, now: Date) {
  const tokens = await pool.query(`WITH batch AS (
    SELECT id FROM password_reset_tokens WHERE expires_at < $1::timestamptz - interval '7 days'
    ORDER BY expires_at,id LIMIT 500 FOR UPDATE SKIP LOCKED
  ) DELETE FROM password_reset_tokens t USING batch WHERE t.id=batch.id`, [now]);
  const limits = await pool.query(`WITH batch AS (
    SELECT identifier_hash FROM password_reset_limits WHERE window_started_at < $1::timestamptz - interval '1 day'
    ORDER BY window_started_at,identifier_hash LIMIT 500 FOR UPDATE SKIP LOCKED
  ) DELETE FROM password_reset_limits t USING batch WHERE t.identifier_hash=batch.identifier_hash`, [now]);
  return { tokens: tokens.rowCount ?? 0, limits: limits.rowCount ?? 0 };
}
export function startPasswordResetCleanup(pool: Pick<Pool, 'query'>, log: (event: string) => void) {
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (running) return;
    running = cleanupPasswordReset(pool, new Date()).then(() => {}).catch(() => { log('password_reset_cleanup_failed'); })
      .finally(() => { running = undefined; });
  }, 600000);
  timer.unref();
  return { async stop() { clearInterval(timer); await running; } };
}
