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
