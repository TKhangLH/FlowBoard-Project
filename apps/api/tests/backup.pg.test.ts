import { expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ client: '18.6', server: '180006', calls: [] as { args: string[]; env: NodeJS.ProcessEnv }[] }));
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  const output = (args: string[], options: { env: NodeJS.ProcessEnv }) => {
    state.calls.push({ args, env: options.env });
    return { stdout: args.includes('--version') ? `pg_dump (PostgreSQL) ${state.client}`
      : args.includes('SHOW server_version_num') ? state.server : 'on', stderr: '' };
  };
  const execFile = Object.assign((_bin: string, args: string[], options: { env: NodeJS.ProcessEnv },
    callback: (error: null, stdout: string, stderr: string) => void) => {
    const result = output(args, options);
    callback(null, result.stdout, result.stderr);
  }, {
    // Node's execFile has a custom promisifier returning both output streams.
    [promisify.custom]: async (_bin: string, args: string[], options: { env: NodeJS.ProcessEnv }) => output(args, options),
  });
  return { execFile };
});
import { PostgresBackup } from '../src/backup/pg.js';
it('rejects client older than server before dump', async () => {
  state.calls = []; state.client = '17.9'; state.server = '180006';
  await expect(new PostgresBackup('postgresql://fake:synthetic@localhost/fake').precheck()).rejects.toThrow('PG_VERSION_MISMATCH');
  expect(state.calls.some(call => call.args.includes('-Fc'))).toBe(false);
});
it('supplies credentials only through sanitized libpq environment and forces read-only', async () => {
  state.calls = []; state.client = '18.6';
  await new PostgresBackup('postgresql://fake:synthetic%3Apass@localhost:54321/fake?sslmode=require').precheck();
  expect(state.calls.every(call => !call.args.join(' ').includes('synthetic'))).toBe(true);
  expect(state.calls[0].env).toMatchObject({ PGDATABASE: 'fake', PGPASSWORD: 'synthetic:pass', PGSSLMODE: 'require', PGPORT: '54321' });
  expect(state.calls[0].env.PGOPTIONS).toContain('default_transaction_read_only=on');
  expect(state.calls[0].env.DATABASE_URL).toBeUndefined();
});
