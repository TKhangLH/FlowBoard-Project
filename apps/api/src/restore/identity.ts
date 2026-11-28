import { readFile, realpath, readlink, readdir } from 'node:fs/promises';
import { join, dirname, basename, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BackupError } from '../backup/core.js';
const exec = promisify(execFile);
const canonical = (path: string) => process.platform === 'win32' ? normalize(path).toLowerCase() : normalize(path);
const allowedPort = (port: number) => Number.isInteger(port) && port > 0 && port <= 65535 && port !== 55432;

export function pidIdentity(text: string, data: string, port: number) {
  const lines = text.trimEnd().split(/\r?\n/);
  const pid = Number(lines[0]), started = Number(lines[2]);
  const recordedPort = Number(lines[3]);
  if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(started) || started <= 0
    || canonical(lines[1] ?? '') !== canonical(data) || !allowedPort(recordedPort) || !allowedPort(port)
    || lines[5] !== '127.0.0.1' || lines[7] !== 'ready') throw new BackupError('UNSAFE_DESTINATION');
  // The requested endpoint is not that of this disposable cluster. Do not connect to it.
  if (recordedPort !== port) throw new BackupError('DESTINATION_UNAVAILABLE');
  return { pid, started };
}

async function windowsProcessEvidence(pid: number, port: number) {
  const system = join(process.env.SystemRoot ?? 'C:/Windows', 'System32');
  const options = { windowsHide: true, timeout: 10000, env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } };
  const script = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; "
    + `(Get-Process -Id ${pid}).Path`;
  try {
    const [processInfo, connections] = await Promise.all([
      exec(join(system, 'WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], options),
      exec(join(system, 'netstat.exe'), ['-ano'], { ...options, maxBuffer: 8 * 1024 * 1024 }),
    ]);
    // Numeric IPv4 and IPv6 listeners have a remote port of zero. Ignore
    // connected sockets without relying on the localized TCP state column.
    const listeners = connections.stdout.split(/\r?\n/)
      .map(line => line.trim().split(/\s+/))
      .filter(([protocol, local, remote]) => protocol === 'TCP' && local?.endsWith(`:${port}`)
        && (!remote || !/:[1-9]\d*$/.test(remote)));
    return {
      executable: processInfo.stdout.trim(),
      ownsListener: listeners.length === 1 && listeners[0].length >= 5 && listeners[0][1] === `127.0.0.1:${port}`
        && listeners[0][2] === '0.0.0.0:0' && listeners[0].at(-1) === String(pid),
    };
  } catch (error) {
    const command = error as { killed?: boolean; signal?: string };
    throw new BackupError(command.killed && command.signal === 'SIGTERM' ? 'PROCESS_INSPECTION_TIMEOUT' : 'PROCESS_INSPECTION_FAILED');
  }
}

export async function verifyClusterProcess(dataDirectory: string, bin: string, port: number) {
  try {
    if (!bin || !allowedPort(port)) throw new Error();
    const root = await realpath(tmpdir()), data = await realpath(dataDirectory);
    if (basename(data) !== 'data' || canonical(dirname(dirname(data))) !== canonical(root)
      || !basename(dirname(data)).startsWith('flowboard-pbi036-')) throw new Error();
    if ((await readFile(join(data, 'PG_VERSION'), 'utf8')).trim() !== '18') throw new Error();
    const identity = pidIdentity(await readFile(join(data, 'postmaster.pid'), 'utf8'), data, port);
    process.kill(identity.pid, 0);
    const expected = await realpath(join(bin, process.platform === 'win32' ? 'postgres.exe' : 'postgres'));
    if (process.platform === 'win32') {
      const evidence = await windowsProcessEvidence(identity.pid, port);
      if (!evidence.ownsListener || !evidence.executable
        || canonical(await realpath(evidence.executable)) !== canonical(expected)) throw new Error();
    } else if (process.platform === 'linux') {
      if (await realpath(await readlink(`/proc/${identity.pid}/exe`)) !== expected) throw new Error();
      const sockets = new Set<string>();
      for (const fd of await readdir(`/proc/${identity.pid}/fd`)) {
        try { sockets.add(await readlink(`/proc/${identity.pid}/fd/${fd}`)); } catch { /* fd may close concurrently */ }
      }
      const listeners = [] as string[][];
      for (const table of ['tcp', 'tcp6']) {
        for (const line of (await readFile(`/proc/net/${table}`, 'utf8')).trim().split('\n').slice(1)) {
          const fields = line.trim().split(/\s+/);
          if (fields[3] === '0A' && parseInt(fields[1].split(':')[1], 16) === port) listeners.push(fields);
        }
      }
      if (!listeners.length || listeners.some(fields => fields[1].split(':')[0] !== '0100007F' || !sockets.has(`socket:[${fields[9]}]`))) throw new Error();
    } else throw new Error(); // Unsupported OS identity inspection fails closed.
    return { ...identity, data };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError('UNSAFE_DESTINATION');
  }
}
