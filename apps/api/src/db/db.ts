import type pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

// The caller owns the configured pool and its shutdown lifecycle.
export const createDatabase = (pool: pg.Pool) => drizzle(pool);
export type Database = ReturnType<typeof createDatabase>;
