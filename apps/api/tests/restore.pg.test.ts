import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ failure: false, source: 18, server: 180006, extension: '',
  calls: [] as { args: string[]; options: { env: NodeJS.ProcessEnv; timeout: number; windowsHide: boolean } }[] }));
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  const output = async (_bin: string, args: string[], options: typeof state.calls[number]['options']) => {
    state.calls.push({ args, options });
    if (state.failure) throw new Error('raw stderr password');
    return { stdout: args.includes('--version') ? 'pg_restore (PostgreSQL) 18.6'
      : `; Dumped from database version: ${state.source}.6\n; Dumped by pg_dump version: 18.6\n${state.extension}`, stderr: '' };
  };
  return { execFile: Object.assign(() => {}, { [promisify.custom]: output }) };
});
import { PostgresRestore } from '../src/restore/pg.js';
import { PostgresCommandError } from '../src/restore/postgres-error.js';
import { safeReport } from '../src/restore/core.js';
import { approvedNoLoginRoles } from '../src/restore/disposable-roles.js';

it('reports only public built-in role names and accepts only a distinct approved set', () => {
  const error = new PostgresCommandError({
    stderr: 'pg_restore: error: could not execute query: ERROR:  role "authenticated" does not exist\nDETAIL: synthetic-secret',
  });
  expect(safeReport('FAIL', error)).toEqual({
    status: 'FAIL', code: 'RESTORE_COMMAND_FAILED', postgresError: 'MISSING_ROLE', missingRole: 'authenticated',
  });
  expect(approvedNoLoginRoles({})).toEqual([]);
  expect(approvedNoLoginRoles({ PBI036_APPROVED_NOLOGIN_ROLES: 'anon,authenticated' })).toEqual(['anon', 'authenticated']);
  for (const value of ['private_fixture', 'anon,anon', 'authenticated"']) {
    expect(() => approvedNoLoginRoles({ PBI036_APPROVED_NOLOGIN_ROLES: value })).toThrow('APPROVED_NOLOGIN_ROLE_INVALID');
  }
});
it.each([
  ['could not execute query: ERROR:  role "private_fixture" does not exist', 'MISSING_ROLE'],
  ['could not execute query: ERROR:  extension "private_fixture" is not available', 'MISSING_EXTENSION'],
  ['COPY failed for table "private_fixture": ERROR:  duplicate key value violates unique constraint "private_fixture"', 'CONSTRAINT_VIOLATION'],
  ['could not execute query: ERROR:  permission denied for schema private_fixture', 'PERMISSION_DENIED'],
  ['could not execute query: ERROR:  private_fixture', 'UNKNOWN'],
])('emits only the safe category for a pg_restore failure (%#)', (header, postgresError) => {
  const stderr = `pg_restore: error: ${header}\nDETAIL: synthetic-secret\nCommand was: SELECT 'synthetic-secret';\n`
    + 'pg_restore: error: could not execute query: ERROR:  role "synthetic-secret" does not exist';
  const error = new PostgresCommandError({ stderr });
  expect(safeReport('FAIL', error)).toEqual({ status: 'FAIL', code: 'RESTORE_COMMAND_FAILED', postgresError });
  expect(JSON.stringify(error)).not.toMatch(/private_fixture|synthetic-secret|stderr/);
});
const id = 'a'.repeat(32);
const adapter = (timeout = 600000) => new PostgresRestore(`postgresql://flowboard_disposable:synthetic@127.0.0.1:5433/flowboard_restore_${id}`, id, 'unused', '', timeout);
beforeEach(() => { state.failure = false; state.source = 18; state.extension = ''; state.calls = []; });
it.each([1, 100, 600000])('TC18/19/21 fails closed on process rejection with timeout %i and redacts stderr', async timeout => {
  const pg = adapter(timeout); vi.spyOn(pg, 'guard').mockResolvedValue(); state.failure = true;
  try {
    await expect(pg.restore('synthetic.dump')).rejects.toThrow('RESTORE_COMMAND_FAILED');
    const call = state.calls[0]; expect(call.options.timeout).toBe(timeout); expect(call.options.windowsHide).toBe(true);
    expect(call.args).toContain('--single-transaction'); expect(call.args).not.toContain('--clean'); expect(call.args).not.toContain('--create');
    expect(call.args.join(' ')).not.toContain('synthetic@'); expect(call.options.env.DATABASE_URL).toBeUndefined();
  } finally { await pg.close(); }
});
it('TC10 rejects newer source before restore', async () => {
  const pg = adapter(); state.source = 19;
  vi.spyOn(pg.pool, 'query').mockResolvedValue({ rows: [{ server_version_num: '180006' }] } as never);
  try { await expect(pg.inspect('synthetic.dump')).rejects.toThrow('PG_VERSION_MISMATCH'); }
  finally { await pg.close(); }
});
it('TC10 refuses unreviewed extensions before data extraction/writes', async () => {
  const pg = adapter(); state.extension = '3; 3079 1 EXTENSION - unreviewed_extension';
  vi.spyOn(pg.pool, 'query').mockResolvedValue({ rows: [{ server_version_num: '180006' }] } as never);
  try {
    await expect(pg.inspect('synthetic.dump')).rejects.toThrow('EXTENSION_UNSUPPORTED');
    expect(state.calls.some(c => c.args.includes('--data-only'))).toBe(false);
  } finally { await pg.close(); }
});
it.each([
  { available: [], preload: '', code: 'EXTENSION_UNAVAILABLE' },
  { available: [{ name: 'supabase_vault' }], preload: '', code: 'VAULT_NOT_CONFIGURED' },
  { available: [{ name: 'supabase_vault' }], preload: 'supabase_vault', code: 'VAULT_NOT_CONFIGURED' },
])('blocks Vault before extraction when the destination is not ready ($code)', async ({ available, preload, code }) => {
  const pg = adapter();
  state.extension = '3; 3079 1 EXTENSION - supabase_vault';
  vi.spyOn(pg.pool, 'query').mockResolvedValueOnce({ rows: [{ server_version_num: '180006' }] } as never)
    .mockResolvedValueOnce({ rows: available } as never)
    .mockResolvedValueOnce({ rows: [{ shared_preload_libraries: preload }] } as never)
    .mockResolvedValueOnce({ rows: [{ script: '' }] } as never);
  try {
    await expect(pg.inspect('synthetic.dump')).rejects.toThrow(code);
    expect(state.calls.some(call => call.args.includes('--data-only'))).toBe(false);
  } finally { await pg.close(); }
});

it('returns a safe error if restored Vault rows cannot be decrypted', async () => {
  const pg = adapter();
  const query = vi.spyOn(pg.pool, 'query').mockImplementation(async (sql) => {
    if (typeof sql === 'string' && sql.includes('vault.decrypted_secrets')) throw new Error('synthetic private error');
    return { rowCount: typeof sql === 'string' && sql.includes('pg_extension') ? 1 : 0 } as never;
  });
  try {
    await expect(pg.relations()).rejects.toThrow('VAULT_VERIFICATION_FAILED');
    expect(query).toHaveBeenLastCalledWith('SELECT count(*) = count(decrypted_secret) AS verified FROM vault.decrypted_secrets');
  } finally { await pg.close(); }
});
