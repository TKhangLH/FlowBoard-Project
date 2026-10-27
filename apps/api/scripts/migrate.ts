import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { requireIsolatedDatabase } from '../src/db/safety.js';

async function run() {
  const purpose = process.env.NODE_ENV === 'test' ? 'test' : 'local';
  const pool = new pg.Pool({ connectionString: requireIsolatedDatabase(process.env, purpose), connectionTimeoutMillis: 5000 });
  try { await migrate(drizzle(pool), { migrationsFolder: './drizzle' }); }
  finally { await pool.end(); }
}
run().then(() => console.log('Auth migrations completed on isolated database.')).catch(() => {
  console.error('Auth migration failed; verify isolated database configuration (details withheld).'); process.exitCode = 1;
});
