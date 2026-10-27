import { buildApp } from './src/app.js';
import { readConfig } from './src/config.js';
import { workspaceRoutes } from './src/routes/workspace.routes.js';
import { pool } from './src/db/db.js';
import { config as dotenvConfig } from 'dotenv';
import { resolve } from 'path';

dotenvConfig({ path: resolve(process.cwd(), '.env') });
dotenvConfig({ path: resolve(process.cwd(), '../../.env') });

async function start() {
  const config = readConfig(process.env);
  pool.on('error', () => console.error('Database connection failed (details withheld)'));
  try {
    const app = await buildApp({ config, logger: true });
    app.register(workspaceRoutes);
    app.get('/health', async () => ({ status: 'FlowBoard API is running' }));
    await app.listen({ port: config.port, host: '0.0.0.0' });
    console.log(`Server is running at http://localhost:${config.port}`);
  } catch {
    await pool.end();
    throw new Error('Startup failed (details withheld)');
  }
}
start().catch(() => {
  console.error('Startup failed: check configuration and services (values withheld)');
  process.exitCode = 1;
});