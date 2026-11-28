import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
const state = vi.hoisted(() => ({ version: '18', pid: '', executable: '', connections: '', failure: false, timeout: false }));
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
  return { execFile: Object.assign(() => {}, { [promisify.custom]: async (file: string) => {
    if (state.failure) throw new Error('synthetic credential in stderr');
    if (state.timeout && file.endsWith('netstat.exe')) throw Object.assign(new Error('synthetic stderr'), { killed: true, signal: 'SIGTERM' });
    return { stdout: file.endsWith('netstat.exe') ? state.connections : state.executable, stderr: '' };
  } }) };
});
import { verifyClusterProcess } from '../src/restore/identity.js';
const data = join(tmpdir(), 'flowboard-pbi036-synthetic', 'data');
const bin = join(tmpdir(), 'synthetic-pg-bin');
beforeEach(() => {
  state.version = '18'; state.failure = false; state.timeout = false;
  state.connections = '  TCP  127.0.0.1:5433  0.0.0.0:0  LISTENING  123\r\n'
    + '  TCP  127.0.0.1:5433  127.0.0.1:58881  ESTABLISHED  456\r\n';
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
  const code = field === 'inspection' && process.platform === 'win32' ? 'PROCESS_INSPECTION_FAILED' : 'UNSAFE_DESTINATION';
  await expect(verifyClusterProcess(data, bin, 5433)).rejects.toThrow(code);
});
it('rejects a directory outside the disposable scope before inspecting processes', async () => {
  await expect(verifyClusterProcess(join(tmpdir(), 'shared', 'data'), bin, 5433)).rejects.toThrow('UNSAFE_DESTINATION');
  expect(process.kill).not.toHaveBeenCalled();
});
it('rejects a reserved listener before inspecting processes', async () => {
  await expect(verifyClusterProcess(data, bin, 55432)).rejects.toThrow('UNSAFE_DESTINATION');
  expect(process.kill).not.toHaveBeenCalled();
});
it('reports an unavailable endpoint if the valid PID file points to a different port', async () => {
  await expect(verifyClusterProcess(data, bin, 5434)).rejects.toThrow('DESTINATION_UNAVAILABLE');
  expect(process.kill).not.toHaveBeenCalled();
});
it.skipIf(process.platform !== 'win32').each([
  'TCP 127.0.0.1:5433 0.0.0.0:0 LISTENING 456',
  'TCP 0.0.0.0:5433 0.0.0.0:0 LISTENING 123',
  'TCP 127.0.0.1:5433 0.0.0.0:0 LISTENING 123\r\nTCP [::]:5433 [::]:0 LISTENING 456',
  'TCP 127.0.0.1:54330 0.0.0.0:0 LISTENING 123',
  'TCP 127.0.0.1:5433 127.0.0.1:58881 ESTABLISHED 123',
])('rejects missing, mismatched or non-loopback Windows listener evidence: %s', async connections => {
  state.connections = connections;
  await expect(verifyClusterProcess(data, bin, 5433)).rejects.toThrow('UNSAFE_DESTINATION');
});
it.skipIf(process.platform !== 'win32')('distinguishes a Windows inspection timeout from mismatched identity', async () => {
  state.timeout = true;
  await expect(verifyClusterProcess(data, bin, 5433)).rejects.toThrow('PROCESS_INSPECTION_TIMEOUT');
});
