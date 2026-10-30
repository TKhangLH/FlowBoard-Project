import { mkdtemp, mkdir, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { requireIsolatedDatabase } from '../src/db/safety.js';

export async function isolatedFixture() {
  const source = requireIsolatedDatabase(process.env, 'test');
  const name = `flowboard_test_reconcile_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Pool({ connectionString: source, connectionTimeoutMillis: 3000 });
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(source); url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), connectionTimeoutMillis: 3000 });
  return { pool, async close() {
    await pool.end();
    try { await admin.query(`DROP DATABASE "${name}"`); } finally { await admin.end(); }
  } };
}

export async function applyHistory(pool: pg.Pool, history: 'auth' | 'workspace') {
  // Actual historical migrator execution, never fabricated ledger rows.
  // The workspace fixture contains DROP statements: execute only on an empty owned DB.
  const occupied = await pool.query(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' LIMIT 1`);
  if (occupied.rowCount) throw new Error('Historical fixture requires an empty database');
  const folder = await mkdtemp(join(tmpdir(), 'flowboard-history-'));
  try {
    await mkdir(join(folder, 'meta'));
    await copyFile(resolve(`drizzle/history/${history}-journal.json`), join(folder, 'meta/_journal.json'));
    for (const file of history === 'auth' ? ['0000_lush_nick_fury.sql', '0001_old_the_spike.sql'] : ['0000_initial.sql']) {
      await copyFile(resolve('drizzle', file), join(folder, file));
    }
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally { await rm(folder, { recursive: true, force: true }); }
}
