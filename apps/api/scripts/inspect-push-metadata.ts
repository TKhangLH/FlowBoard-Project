import pg from 'pg';
import { runReadOnlyCheck } from '../src/db/read-only-check.js';
import { safeFailure } from '../src/diagnostics.js';

async function main() {
  // Environment is supplied by the caller. This script never loads .env files.
  if (!process.env.DATABASE_URL) {
    console.error(JSON.stringify({ event: 'push_metadata_failed', code: 'DATABASE_URL_REQUIRED' }));
    process.exitCode = 1;
    return;
  }
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  // The shared lifecycle owns BEGIN READ ONLY, ROLLBACK, release and pool.end.
  // Both catalog queries run sequentially on the same checked-out client.
  const result = await runReadOnlyCheck(pool, async client => {
    await client.query('SET LOCAL search_path = pg_catalog');
    const usersId = (await client.query(`SELECT
      n.nspname AS table_schema,
      c.relname AS table_name,
      a.attname AS column_name,
      format_type(a.atttypid, a.atttypmod) AS data_type,
      a.attnotnull AS not_null,
      a.attidentity AS identity_kind,
      pg_get_expr(d.adbin, d.adrelid) AS default_expression
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE n.nspname = 'public' AND c.relname = 'users'
        AND a.attname = 'id' AND NOT a.attisdropped`)).rows;
    const workspaceSlugIndex = (await client.query(`SELECT
      tn.nspname AS table_schema,
      t.relname AS table_name,
      ix.relname AS index_name,
      pg_get_indexdef(i.indexrelid) AS index_definition,
      i.indisunique AS is_unique,
      i.indisvalid AS is_valid,
      i.indisready AS is_ready,
      pg_get_expr(i.indpred, i.indrelid) AS predicate,
      k.conname AS constraint_name,
      k.contype AS constraint_type
      FROM pg_index i
      JOIN pg_class ix ON ix.oid = i.indexrelid
      JOIN pg_class t ON t.oid = i.indrelid
      JOIN pg_namespace tn ON tn.oid = t.relnamespace
      LEFT JOIN pg_constraint k ON k.conindid = i.indexrelid AND k.conrelid = i.indrelid
      WHERE tn.nspname = 'public' AND t.relname = 'workspaces'
        AND ix.relname = 'workspaces_slug_unique'`)).rows;
    const problems: string[] = [];
    if (usersId.length !== 1) problems.push('Expected exactly one public.users.id catalog entry.');
    if (workspaceSlugIndex.length !== 1) problems.push('Expected exactly one public.workspaces_slug_unique index entry.');
    return { usersId, workspaceSlugIndex, problems };
  }, failure => {
    process.exitCode = 1;
    console.error(JSON.stringify({ event: 'push_metadata_failed', ...failure }));
  });
  // No output containing host, connection string, application rows or raw errors.
  if (result.report) console.log(JSON.stringify(result.report, null, 2));
  if (!result.ok) process.exitCode = 1;
}

main().catch(error => {
  console.error(JSON.stringify({ event: 'push_metadata_failed', ...safeFailure(error, 'db.inspect') }));
  process.exitCode = 1;
});
