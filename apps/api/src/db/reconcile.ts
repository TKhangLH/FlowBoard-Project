import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { baselineShape } from './baseline.js';

type Baseline = 'empty' | 'auth' | 'workspace';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const canonical = (value: unknown) => JSON.stringify(value);
export class BaselineError extends Error {
  constructor() {
    super('Unsupported database baseline. No reconciliation applied. Follow docs/migration-reconciliation.md; do not edit migration history or insert ledger rows.');
  }
}
const refuse = (): never => { throw new BaselineError(); };

export async function reconcileDatabase(pool: Pool, folder = resolve('drizzle')) {
  const read = (name: string) => readFile(resolve(folder, name), 'utf8');
  const [auth0, auth1, historicalWorkspace, workspace, addAuth, manifestText] = await Promise.all([
    read('0000_lush_nick_fury.sql'), read('0001_old_the_spike.sql'), read('0000_initial.sql'),
    read('0002_workspace.sql'), read('reconcile/workspace-to-auth.sql'), read('reconcile/baselines.json'),
  ]);
  const manifest = JSON.parse(manifestText);
  const sources = [auth0, auth1, historicalWorkspace, workspace, addAuth].map(s => s.replaceAll('\r\n', '\n'));
  if (canonical(sources.map(digest)) !== canonical(manifest.sources)) refuse();
  const planHash = digest(canonical({ sources: manifest.sources, shapes: manifest.shapes }));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL search_path = public, pg_catalog");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query('SELECT pg_advisory_xact_lock(192837465, 63001)');
    const metadata = (await client.query(`SELECT c.relname AS name, c.relkind AS kind
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='drizzle'
      ORDER BY c.relname`)).rows;
    const allowed = new Set(['__drizzle_migrations', '__drizzle_migrations_id_seq', '__drizzle_migrations_pkey',
      'flowboard_reconciliation', 'flowboard_reconciliation_pkey']);
    if (metadata.some(r => !allowed.has(r.name))) refuse();
    const hasLedger = metadata.some(r => r.name === '__drizzle_migrations' && r.kind === 'r');
    const history = hasLedger
      ? (await client.query('SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at,id')).rows
      : [];
    const matchesHistory = (sql: string[], times: string[]) => history.length === sql.length && history.every((row, i) =>
      row.created_at === times[i] && [digest(sql[i].replaceAll('\r\n', '\n')),
        digest(sql[i].replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'))].includes(row.hash));
    // LF and CRLF hashes represent the two Git checkout encodings of the unchanged files.
    const authHistory = matchesHistory([auth0, auth1], ['1793086805087', '1793089913902']);
    const workspaceHistory = matchesHistory([historicalWorkspace], ['1793120000000']);
    let shape = await baselineShape(client);
    const equalShape = (name: string) => canonical(shape) === canonical(manifest.shapes[name]);
    const hasReceipt = metadata.some(r => r.name === 'flowboard_reconciliation' && r.kind === 'r');
    if (hasReceipt) {
      const receipts = (await client.query('SELECT version, baseline, plan_hash FROM drizzle.flowboard_reconciliation')).rows;
      if (receipts.length !== 1 || receipts[0].version !== 1 || receipts[0].plan_hash !== planHash) refuse();
      const baseline = receipts[0].baseline as Baseline;
      if (!(baseline === 'empty' && !hasLedger || baseline === 'auth' && authHistory || baseline === 'workspace' && workspaceHistory)) refuse();
      if (!equalShape(baseline === 'workspace' ? 'workspaceFinal' : 'authFinal')) refuse();
      await client.query('COMMIT');
      return { baseline, changed: false };
    }
    let baseline: Baseline;
    if (!hasLedger && metadata.length === 0 && equalShape('empty')) baseline = 'empty';
    else if (authHistory && equalShape('auth')) baseline = 'auth';
    else if (workspaceHistory && equalShape('workspace')) baseline = 'workspace';
    else return refuse();
    // Freeze known tables against concurrent DDL/writes, then recheck the catalog.
    // Operators must stop application writers during migration.
    const tables = baseline === 'auth' ? ['users', 'refresh_tokens', 'login_attempts']
      : baseline === 'workspace' ? ['users', 'workspaces', 'workspace_members'] : [];
    if (tables.length) await client.query(`LOCK TABLE ${tables.map(t => `public."${t}"`).join(',')} IN ACCESS EXCLUSIVE MODE`);
    shape = await baselineShape(client);
    if (!equalShape(baseline)) refuse();
    // Never execute historicalWorkspace: it is evidence, not an executable upgrade.
    const steps = baseline === 'empty' ? [auth0, auth1, workspace] : baseline === 'auth' ? [workspace] : [addAuth];
    for (const sql of steps) await client.query(sql);
    shape = await baselineShape(client);
    if (!equalShape(baseline === 'workspace' ? 'workspaceFinal' : 'authFinal')) refuse();
    if (!hasLedger) await client.query('CREATE SCHEMA drizzle');
    await recordReceipt(client, baseline, planHash);
    await client.query('COMMIT');
    return { baseline, changed: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    // No raw SQL, row values or driver errors escape the migration command.
    if (error instanceof BaselineError) throw error;
    throw new Error('Database reconciliation failed and was rolled back (details withheld). Review docs/migration-reconciliation.md.');
  } finally { client.release(); }
}

async function recordReceipt(client: PoolClient, baseline: Baseline, planHash: string) {
  await client.query(`CREATE TABLE drizzle.flowboard_reconciliation (
    version integer PRIMARY KEY, baseline text NOT NULL, plan_hash text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now())`);
  await client.query('INSERT INTO drizzle.flowboard_reconciliation(version,baseline,plan_hash) VALUES (1,$1,$2)', [baseline, planHash]);
}
