import pg from 'pg';
import { createDatabase } from './src/db/db.js';
import { createWorkspaceRepository } from './src/repository.js';
import { buildApp } from './src/app.js';
import { readConfig } from './src/config.js';
import { createRepository } from './src/db/repository.js';
import { startAttemptCleanup } from './src/attempt-cleanup.js';

async function start() {
  const config = readConfig(process.env);
  const pool = new pg.Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000 });
  pool.on('error', () => console.error('Database connection failed (details withheld)'));
  try {
    const repo = createRepository(pool);
    const app = await buildApp({ config, repo, workspaceRepo: createWorkspaceRepository(createDatabase(pool)), logger: true });
    let cleanup: ReturnType<typeof startAttemptCleanup> | undefined;
    app.addHook('onListen', async () => {
      cleanup = startAttemptCleanup({ repo, config,
        onDeleted: count => app.log.info({ event: 'login_attempts_cleanup', deleted: count }, 'Attempt cleanup completed'),
        onError: failure => app.log.error({ event: 'login_attempts_cleanup_failed', ...failure }, 'Attempt cleanup failed (details withheld)'),
      });
    });
    app.addHook('onClose', async () => { await cleanup?.stop(); await pool.end(); });
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
    await app.listen({ port: config.port, host: '0.0.0.0' });
  } catch {
    await pool.end();
    throw new Error('Startup failed (details withheld)');
  }
}
start().catch(() => { console.error('Startup failed: check configuration and services (values withheld)'); process.exitCode = 1; });
