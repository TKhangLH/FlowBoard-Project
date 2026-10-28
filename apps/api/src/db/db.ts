import type pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';

loadEnv({ path: resolve(process.cwd(), '.env') });
loadEnv({ path: resolve(process.cwd(), '../../.env') });

// The caller owns the configured pool and its shutdown lifecycle.
export const createDatabase = (pool: pg.Pool) => drizzle(pool);
export type Database = ReturnType<typeof createDatabase>;
