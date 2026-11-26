import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
const state = vi.hoisted(() => ({ version: '18', pid: '', executable: '', owned: true, failure: false }));
vi.mock('node:fs/promises', () => ({
  realpath: async (path: string) => normalize(path),
  readFile: async (path: string) => {
    if (path.endsWith('PG_VERSION')) return state.version;
    if (path.endsWith('postmaster.pid')) return state.pid;
    return 'header\n 0: 0100007F:1539 00000000:0000 0A 0 0 0 0 0 12345\n';
  },
  readdir: async () => ['1'],
  readlink: async (path: string) => path.endsWith('/exe') ? state.executable : 'socket:[12345]',
}));
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  return { execFile: Object.assign(() => {}, { [promisify.custom]: async () => {
    if (state.failure) throw new Error('synthetic credential in stderr');
    return { stdout: JSON.stringify({ path: state.executable, owned: state.owned }), stderr: '' };
  } }) };
});
import { verifyClusterProcess } from '../src/restore/identity.js';
const data = join(tmpdir(), 'flowboard-pbi036-synthetic', 'data');
const bin = join(tmpdir(), 'synthetic-pg-bin');
beforeEach(() => {
  state.version = '18'; state.failure = false; state.owned = true;
  state.executable = join(bin, process.platform === 'win32' ? 'postgres.exe' : 'postgres');
  state.pid = `123\n${data}\n1800000000\n5433\n\n127.0.0.1\n\nready   \n`;
  vi.spyOn(process, 'kill').mockImplementation(() => true);
});
afterEach(() => vi.restoreAllMocks());
it('verifies a synthetic process, PID file, version and listener without starting PostgreSQL', async () => {
  await expect(verifyClusterProcess(data, bin, 5433)).resolves.toMatchObject({ pid: 123, started: 1800000000 });
  expect(process.kill).toHaveBeenCalledWith(123, 0);
});
it.each(['version', 'pid', 'executable', 'dead', 'inspection'] as const)('fails closed on missing or mismatched OS evidence: %s', async field => {
  if (field === 'version') state.version = '17';
  if (field === 'pid') state.pid = state.pid.replace('5433', '55432');
  if (field === 'executable') state.executable = join(tmpdir(), 'unknown-postgres');
  if (field === 'dead') vi.mocked(process.kill).mockImplementation(() => { throw new Error('not alive'); });
  if (field === 'inspection') { state.failure = true; state.executable = '/unverified'; }
  await expect(verifyClusterProcess(data, bin, 5433)).rejects.toThrow('UNSAFE_DESTINATION');
});
it('rejects a directory outside the disposable scope before inspecting processes', async () => {
  await expect(verifyClusterProcess(join(tmpdir(), 'shared', 'data'), bin, 5433)).rejects.toThrow('UNSAFE_DESTINATION');
  expect(process.kill).not.toHaveBeenCalled();
});
it('rejects a reserved listener before inspecting processes', async () => {
  await expect(verifyClusterProcess(data, bin, 55432)).rejects.toThrow('UNSAFE_DESTINATION');
  expect(process.kill).not.toHaveBeenCalled();
});
it.skipIf(process.platform !== 'win32')('rejects a listener owned by a proxy or bound beyond loopback', async () => {
  state.owned = false;
  await expect(verifyClusterProcess(data, bin, 5433)).rejects.toThrow('UNSAFE_DESTINATION');
});
