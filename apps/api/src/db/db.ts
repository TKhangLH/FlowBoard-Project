import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';

loadEnv({ path: resolve(process.cwd(), '.env') });
loadEnv({ path: resolve(process.cwd(), '../../.env') });

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

export { pool };
export const db = drizzle(pool);