import { buildApp } from './src/app.js';
import { readConfig } from './src/config.js';
import { workspaceRoutes } from './src/routes/workspace.routes.js';
import { pool } from './src/db/db.js';
import { createRepository } from './src/db/repository.js';
import { startAttemptCleanup } from './src/attempt-cleanup.js';

async function start() {
  let config;
  try {
    config = readConfig(process.env);
  } catch (err) {
    console.error(' LỖI CẤU HÌNH CONFIG (ZOD):', err);
    throw err;
  }

  pool.on('error', (err) => console.error(' LỖI KẾT NỐI DATABASE POOL:', err));

  try {
    const repo = createRepository(pool);
    const app = await buildApp({ config, repo, logger: true });
    let stopCleanup: (() => Promise<void>) | undefined;
    app.addHook('onClose', async () => stopCleanup?.());
    app.register(workspaceRoutes);
    await app.listen({ port: config.port, host: '0.0.0.0' });
    const cleanup = startAttemptCleanup({
      repo,
      config,
      onDeleted: count => app.log.info({ event: 'attempt_cleanup', deleted: count }),
      onError: () => app.log.error({ event: 'attempt_cleanup_failed' }),
    });
    stopCleanup = () => cleanup.stop();
    console.log(`Server is running at http://localhost:${config.port}`);
  } catch (err) {
    console.error(' LỖI KHỞI ĐỘNG SERVER / DATABASE:', err);
    await pool.end();
    throw err;
  }
}

start().catch((err) => {
  console.error(' CHI TIẾT LỖI GỐC KHIẾN SERVER SẬP:');
  console.error(err);
  process.exitCode = 1;
});