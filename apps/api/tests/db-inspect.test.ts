import type { PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { inspectDatabase } from '../src/db/inspect.js';

// Catalog fixtures only. These tests never connect to PostgreSQL.
function catalog(options: { unresolved?: boolean; history?: boolean } = {}) {
  const calls: string[] = [];
  const query = async (sql: string, values: unknown[] = []) => {
    calls.push(sql);
    if (sql.includes('current_user AS role')) return { rows: [{ role: 'fixture_role', search_path: 'public' }] };
    if (sql.includes('WHERE c.oid=to_regclass')) return { rows: options.unresolved ? [] : [{
      oid: values[0], schema: values[0] === 'users' ? 'auth' : 'public',
      relkind: 'r', schema_usage: true, can_delete: false, rls_active: true,
    }] };
    if (sql.includes('FROM pg_catalog.pg_attribute')) return { rows: [{
      position: 1, name: values[0] === 'login_attempts' ? 'identifier_hash' : 'id',
      type: 'text', not_null: true, has_default: false, can_select: false, can_insert: false, can_update: false,
    }] };
    if (sql.includes("n.nspname='drizzle'")) return { rows: options.history
      ? ['id', 'hash', 'created_at'].map(column => ({ schema: 'drizzle', name: '__drizzle_migrations', column })) : [] };
    if (sql.includes('FROM drizzle.__drizzle_migrations')) throw { code: '42501', detail: 'PRIVATE' };
    return { rows: [] };
  };
  return { client: { query } as unknown as Pick<PoolClient, 'query'>, calls };
}

describe('read-only catalog audit', () => {
  it('reports unresolved relations rather than treating an empty catalog as healthy', async () => {
    const f = catalog({ unresolved: true });
    const report = await inspectDatabase(f.client);
    expect(report.problems).toEqual([
      'users: not resolved by search_path', 'login_attempts: not resolved by search_path',
      'refresh_tokens: not resolved by search_path',
    ]);
  });
  it('detects wrong schema, missing columns, types, permissions, keys and RLS', async () => {
    const f = catalog();
    const report = await inspectDatabase(f.client);
    expect(report.problems).toEqual(expect.arrayContaining([
      'users: resolves to Supabase auth schema; do not modify it',
      'users.id: type/nullability/default presence mismatch',
      'users.failed_login_count: missing column',
      'login_attempts.identifier_hash: missing INSERT',
      'login_attempts.identifier_hash: missing UPDATE',
      'login_attempts: missing DELETE for cleanup',
      'login_attempts: RLS active; policy review required',
      'login_attempts: primary key shape mismatch',
      'refresh_tokens: user foreign key shape mismatch',
    ]));
    for (const sql of f.calls) {
      expect(sql.trimStart()).toMatch(/^SELECT\b/);
      // Every FROM/JOIN targets catalogs, not auth data.
      for (const match of sql.matchAll(/\b(?:FROM|JOIN)\s+([\w.]+)/gi)) expect(match[1]).toMatch(/^pg_catalog\./);
    }
  });
  it('isolates denied migration history with a savepoint and exposes only its safe code', async () => {
    const f = catalog({ unresolved: true, history: true });
    const report = await inspectDatabase(f.client);
    expect(report.history).toEqual([{ source: 'drizzle.__drizzle_migrations', code: '42501' }]);
    expect(f.calls).toContain('ROLLBACK TO SAVEPOINT migration_history');
    expect(f.calls).toContain('RELEASE SAVEPOINT migration_history');
    expect(JSON.stringify(report)).not.toContain('PRIVATE');
  });
});
