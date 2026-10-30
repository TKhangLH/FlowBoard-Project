import type { QueryResult, QueryResultRow } from 'pg';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { users, loginAttempts, refreshTokens } from './schema.js';
import { safeFailure } from '../diagnostics.js';

interface ColumnInfo {
  position: number; name: string; type: string; not_null: boolean; has_default: boolean;
  can_select: boolean; can_insert: boolean; can_update: boolean;
}

interface RelationInfo {
  oid: number; schema: string; relkind: string; rls: boolean; force_rls: boolean;
  schema_usage: boolean; can_delete: boolean; rls_active: boolean;
}

export interface InspectionClient {
  query<Row extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
}

// All inspection SQL reads catalogs or migration metadata, never auth table rows.
export async function inspectDatabase(client: InspectionClient) {
  const session = (await client.query(`SELECT current_user AS role, current_database() AS database,
    current_setting('search_path') AS search_path, current_schemas(true) AS effective_schemas,
    has_database_privilege(current_database(), 'CONNECT') AS can_connect`)).rows[0];
  const problems: string[] = [];
  const tables: Array<{ name: string; schema: string; columns: ColumnInfo[]; [key: string]: unknown }> = [];
  const candidates = (await client.query(`SELECT n.nspname AS schema, c.relname AS name,
    has_schema_privilege(n.oid,'USAGE') AS schema_usage, pg_table_is_visible(c.oid) AS visible
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relname IN ('users','login_attempts','refresh_tokens') AND c.relkind IN ('r','p')
    ORDER BY n.nspname,c.relname`)).rows;
  for (const table of [users, loginAttempts, refreshTokens]) {
    const config = getTableConfig(table);
    const name = config.name;
    const relation = (await client.query<RelationInfo>(`SELECT c.oid, n.nspname AS schema,
      c.relkind, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
      has_schema_privilege(n.oid, 'USAGE') AS schema_usage,
      has_table_privilege(c.oid, 'DELETE') AS can_delete,
      row_security_active(c.oid) AS rls_active
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE c.oid=to_regclass($1)`, [name])).rows[0];
    if (!relation) { problems.push(`${name}: not resolved by search_path`); continue; }
    if (relation.schema === 'auth') problems.push(`${name}: resolves to Supabase auth schema; do not modify it`);
    if (!['r', 'p'].includes(relation.relkind)) problems.push(`${name}: expected ordinary/partitioned table`);
    if (!relation.schema_usage) problems.push(`${name}: missing schema USAGE`);
    if (relation.rls_active) problems.push(`${name}: RLS active; policy review required`);
    const columns = (await client.query<ColumnInfo>(`SELECT a.attnum AS position, a.attname AS name,
      format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull AS not_null,
      a.atthasdef AS has_default,
      has_column_privilege(a.attrelid,a.attnum,'SELECT') AS can_select,
      has_column_privilege(a.attrelid,a.attnum,'INSERT') AS can_insert,
      has_column_privilege(a.attrelid,a.attnum,'UPDATE') AS can_update
      FROM pg_catalog.pg_attribute a WHERE a.attrelid=$1
      AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`, [relation.oid])).rows;
    for (const expected of config.columns) {
      const col = columns.find(c => c.name === expected.name);
      if (!col) { problems.push(`${name}.${expected.name}: missing column`); continue; }
      if (col.type !== expected.getSQLType() || col.not_null !== expected.notNull || col.has_default !== expected.hasDefault) {
        problems.push(`${name}.${expected.name}: type/nullability/default presence mismatch`);
      }
      const updateNeeded = name === 'login_attempts' || (name === 'users'
        ? ['failed_login_count', 'locked_until', 'updated_at'].includes(expected.name)
        : ['used_at', 'revoked_at'].includes(expected.name));
      if (!col.can_select) problems.push(`${name}.${expected.name}: missing SELECT`);
      if (name !== 'users' && !col.can_insert) problems.push(`${name}.${expected.name}: missing INSERT`);
      if (updateNeeded && !col.can_update) problems.push(`${name}.${expected.name}: missing UPDATE`);
    }
    if (name !== 'users') {
      for (const col of columns) {
        if (!config.columns.some(expected => expected.name === col.name) && col.not_null && !col.has_default) {
          problems.push(`${name}.${col.name}: extra required column may block repository INSERT`);
        }
      }
    }
    if (name === 'login_attempts' && !relation.can_delete) problems.push(`${name}: missing DELETE for cleanup`);
    const constraints = (await client.query(`SELECT k.conname AS name, k.contype AS type,
      k.convalidated AS validated, k.conkey AS columns, k.confkey AS referenced_columns,
      rn.nspname AS referenced_schema, rc.relname AS referenced_table, k.confdeltype AS on_delete
      FROM pg_catalog.pg_constraint k
      LEFT JOIN pg_catalog.pg_class rc ON rc.oid=k.confrelid
      LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid=rc.relnamespace
      WHERE k.conrelid=$1 ORDER BY k.conname`, [relation.oid])).rows;
    const expectedConstraints: Record<string, string[]> = {
      users: ['users_pkey', 'users_name_not_empty', 'users_email_not_empty', 'users_failed_count_positive'],
      login_attempts: ['login_attempts_pkey', 'attempts_failed_count_positive'],
      refresh_tokens: ['refresh_tokens_pkey', 'refresh_tokens_token_hash_unique',
        'refresh_expiry_after_creation', 'refresh_tokens_user_id_users_id_fk'],
    };
    for (const constraint of expectedConstraints[name]) {
      if (!constraints.some(c => c.name === constraint && c.validated)) problems.push(`${name}: review missing/unvalidated constraint ${constraint}`);
    }
    const primary = constraints.find(c => c.type === 'p');
    const primaryColumn = columns.find(c => c.name === (name === 'login_attempts' ? 'identifier_hash' : 'id'));
    if (!primary || primary.columns?.length !== 1 || primary.columns[0] !== primaryColumn?.position) {
      problems.push(`${name}: primary key shape mismatch`);
    }
    if (name === 'refresh_tokens') {
      const fk = constraints.find(c => c.name === 'refresh_tokens_user_id_users_id_fk');
      const userId = columns.find(c => c.name === 'user_id');
      const resolvedUsers = tables.find(t => t.name === 'users');
      const id = resolvedUsers?.columns.find(c => c.name === 'id');
      if (!fk || fk.type !== 'f' || fk.referenced_schema !== resolvedUsers?.schema || fk.referenced_table !== 'users'
        || fk.on_delete !== 'c' || fk.columns?.length !== 1 || fk.columns[0] !== userId?.position
        || fk.referenced_columns?.length !== 1 || fk.referenced_columns[0] !== id?.position) {
        problems.push(`${name}: user foreign key shape mismatch`);
      }
    }
    const indexes = (await client.query(`SELECT ic.relname AS name, i.indisunique AS is_unique,
      i.indisvalid AS valid, i.indisready AS ready
      FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ic ON ic.oid=i.indexrelid
      WHERE i.indrelid=$1 ORDER BY ic.relname`, [relation.oid])).rows;
    for (const index of config.indexes) {
      if (!indexes.some(i => i.name === index.config.name && i.valid && i.ready && i.is_unique === index.config.unique)) {
        problems.push(`${name}: review missing/invalid index ${index.config.name}`);
      }
    }
    const policies = (await client.query(`SELECT policyname, permissive, roles, cmd
      FROM pg_catalog.pg_policies WHERE schemaname=$1 AND tablename=$2`, [relation.schema, name])).rows;
    tables.push({ name, ...relation, columns, constraints, indexes, policies });
  }
  const migrationTables = (await client.query(`SELECT n.nspname AS schema, c.relname AS name,
    a.attname AS column FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    WHERE (n.nspname='drizzle' AND c.relname='__drizzle_migrations')
       OR (n.nspname='supabase_migrations' AND c.relname='schema_migrations')
    ORDER BY n.nspname,c.relname,a.attnum`)).rows;
  const history: Array<{ source: string; rows?: unknown[]; code?: string }> = [];
  const sources = [
    { schema: 'drizzle', name: '__drizzle_migrations', columns: ['id', 'hash', 'created_at'],
      sql: 'SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at, id LIMIT 200' },
    { schema: 'supabase_migrations', name: 'schema_migrations', columns: ['version'],
      sql: 'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version LIMIT 200' },
  ];
  for (const source of sources) {
    if (!source.columns.every(column => migrationTables.some(m => m.schema === source.schema && m.name === source.name && m.column === column))) continue;
    await client.query('SAVEPOINT migration_history');
    try {
      history.push({ source: `${source.schema}.${source.name}`, rows: (await client.query(source.sql)).rows });
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT migration_history');
      history.push({ source: `${source.schema}.${source.name}`, code: safeFailure(error).code });
    } finally { await client.query('RELEASE SAVEPOINT migration_history'); }
  }
  // History contents are optional: inspect only known metadata fields when readable.
  // Missing history does not prove missing migrations; deployment may use another system.
  return { session, candidates, tables, migrationTables, history, problems,
    limitation: 'Catalog audit only: constraint/index names and shape require DBA review; defaults/check expressions, triggers, policies and runtime connectivity are not proven by this report.' };
}
