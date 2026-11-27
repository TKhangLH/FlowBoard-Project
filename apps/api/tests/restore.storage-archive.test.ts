import { afterEach, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inspectStorageArchive } from '../src/restore/storage-archive.js';
const state = vi.hoisted(() => ({ fail: false, failList: false, version: 18, source: 18, extension: '', calls: [] as { args: string[]; env: NodeJS.ProcessEnv }[] }));
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  return { execFile: Object.assign(() => {}, { [promisify.custom]: async (_executable: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
    state.calls.push({ args, env: options.env });
    if (state.fail || (state.failList && args.includes('--list'))) throw new Error('synthetic secret PostgreSQL stderr');
    return { stdout: args.includes('--version') ? `pg_restore (PostgreSQL) ${state.version}.6`
      : `; Dumped from database version: ${state.source}.6\n; Dumped by pg_dump version: 18.6\n${state.extension}`, stderr: '' };
  } }) };
});
afterEach(() => { state.fail = false; state.failList = false; state.version = 18; state.source = 18; state.extension = ''; state.calls = []; vi.unstubAllEnvs(); });
const bytes = Buffer.from('PGDMP synthetic');
it('runs only --version and --list with isolated environment, then deletes the private temporary archive', async () => {
  vi.stubEnv('DATABASE_URL', 'synthetic-database-secret'); vi.stubEnv('BACKUP_STORAGE_TOKEN', 'synthetic-storage-secret');
  vi.stubEnv('PGHOST', 'remote.invalid');
  await inspectStorageArchive(bytes, join(process.cwd(), 'synthetic-bin'));
  expect(state.calls.map(call => call.args[0])).toEqual(['--version', '--list']);
  for (const call of state.calls) {
    expect(Object.keys(call.env).every(key => ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP'].includes(key))).toBe(true);
    expect(call.env.DATABASE_URL).toBeUndefined(); expect(call.env.PGHOST).toBeUndefined();
    expect(call.args).not.toContain('--dbname'); expect(call.args).not.toContain('--clean'); expect(call.args).not.toContain('--create');
  }
  expect(existsSync(dirname(state.calls[1].args[1]))).toBe(false);
});
it('rejects noncustom archive without spawning any command', async () => {
  await expect(inspectStorageArchive(Buffer.from('plain SQL synthetic'), 'synthetic-bin')).rejects.toThrow('ARCHIVE_FORMAT');
  expect(state.calls).toHaveLength(0);
});
it('redacts process errors and cleans up the archive after inspection fails', async () => {
  state.fail = true;
  await expect(inspectStorageArchive(bytes, 'synthetic-bin')).rejects.toThrow('ARCHIVE_INSPECTION_FAILED');
  // Version fails before TOC inspection, but the temporary archive is still removed.
  expect(state.calls).toHaveLength(1);
});
it.each(['client', 'source'])('rejects unsupported PostgreSQL %s version', async which => {
  if (which === 'client') state.version = 19; else state.source = 19;
  await expect(inspectStorageArchive(bytes, 'synthetic-bin')).rejects.toThrow('PG_VERSION_MISMATCH');
  if (which === 'source') expect(existsSync(dirname(state.calls[1].args[1]))).toBe(false);
});
it('removes the private archive when TOC parsing fails and never exposes raw stderr', async () => {
  state.failList = true;
  await expect(inspectStorageArchive(bytes, 'synthetic-bin')).rejects.toThrow('ARCHIVE_INSPECTION_FAILED');
  expect(existsSync(dirname(state.calls[1].args[1]))).toBe(false);
});
it('rejects extensions outside the supported Restore scope without executing SQL', async () => {
  state.extension = '3; 3079 1 EXTENSION - unreviewed_extension ';
  await expect(inspectStorageArchive(bytes, 'synthetic-bin')).rejects.toMatchObject({
    code: 'EXTENSION_UNSUPPORTED', unsupportedExtensions: [], hasUnrecognizedExtensions: true,
  });
  expect(existsSync(dirname(state.calls[1].args[1]))).toBe(false);
});
it('accepts the five reviewed extensions and plpgsql without executing SQL', async () => {
  state.extension = [
    '3; 3079 1 EXTENSION - plpgsql',
    '4; 3079 2 EXTENSION - unaccent ',
    '5; 3079 3 EXTENSION - uuid-ossp ',
    '6; 0 0 COMMENT - EXTENSION pgcrypto ',
    '7; 3079 4 EXTENSION - pg_stat_statements ',
    '8; 3079 5 EXTENSION - pgcrypto ',
    '9; 3079 6 EXTENSION - supabase_vault ',
  ].join('\r\n');
  await expect(inspectStorageArchive(bytes, 'synthetic-bin')).resolves.toBeUndefined();
  expect(state.calls.map(call => call.args[0])).toEqual(['--version', '--list']);
  expect(existsSync(dirname(state.calls[1].args[1]))).toBe(false);
});
