import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { startAttemptCleanup } from './attempt-cleanup.js';
import type { Config } from './config.js';
import type { InAppNotificationService } from './notifications/contracts.js';
import { startDueSoonNotificationJob } from './notifications/due-soon-job.js';
import { startPasswordResetCleanup } from './password-reset/cleanup.js';
import type { BoardRealtimeHub } from './realtime/board-realtime.js';
import { startPostgresRealtime } from './realtime/postgres-realtime.js';
import type { Repository } from './repository.js';

export function attachBackgroundRuntime(app: FastifyInstance, options: {
  pool: pg.Pool;
  config: Config;
  repo: Repository;
  boardRealtime: BoardRealtimeHub;
  inAppNotificationService: InAppNotificationService;
}) {
  const { pool, config, repo, boardRealtime, inAppNotificationService } = options;
  let cleanup: ReturnType<typeof startAttemptCleanup> | undefined;
  let resetCleanup: ReturnType<typeof startPasswordResetCleanup> | undefined;
  let dueSoonJob: ReturnType<typeof startDueSoonNotificationJob> | undefined;
  let stopRealtime: (() => Promise<void>) | undefined;

  app.addHook('onListen', async () => {
    stopRealtime = startPostgresRealtime(boardRealtime, pool, () => new pg.Client({
      connectionString: process.env.REALTIME_DATABASE_URL?.trim() || config.databaseUrl,
      connectionTimeoutMillis: 5000,
    }), () => app.log.warn('Realtime PostgreSQL transport unavailable'));
    resetCleanup = startPasswordResetCleanup(pool,
      event => app.log.error({ event }, 'Password reset cleanup failed'));
    dueSoonJob = startDueSoonNotificationJob(inAppNotificationService,
      event => app.log.error({ event }, 'Due soon notification check failed'));
    cleanup = startAttemptCleanup({
      repo, config,
      onDeleted: count => app.log.info({ event: 'login_attempts_cleanup', deleted: count }, 'Attempt cleanup completed'),
      onError: failure => app.log.error({ event: 'login_attempts_cleanup_failed', ...failure }, 'Attempt cleanup failed (details withheld)'),
    });
  });

  app.addHook('onClose', async () => {
    await Promise.all([dueSoonJob?.stop(), cleanup?.stop(), resetCleanup?.stop()]);
    await stopRealtime?.();
    await pool.end();
  });
}
