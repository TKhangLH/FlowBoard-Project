import { readFile, realpath, readlink, readdir } from 'node:fs/promises';
import { join, dirname, basename, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BackupError } from '../backup/core.js';
const exec = promisify(execFile);
const canonical = (path: string) => process.platform === 'win32' ? normalize(path).toLowerCase() : normalize(path);

export function pidIdentity(text: string, data: string, port: number) {
  const lines = text.trimEnd().split(/\r?\n/);
  const pid = Number(lines[0]), started = Number(lines[2]);
  if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(started) || started <= 0
    || canonical(lines[1] ?? '') !== canonical(data) || Number(lines[3]) !== port
    || !Number.isInteger(port) || port <= 0 || port > 65535 || port === 55432
    || lines[5] !== '127.0.0.1' || lines[7] !== 'ready') throw new BackupError('UNSAFE_DESTINATION');
  return { pid, started };
}

export async function verifyClusterProcess(dataDirectory: string, bin: string, port: number) {
  try {
    if (!bin || port === 55432) throw new Error();
    const root = await realpath(tmpdir()), data = await realpath(dataDirectory);
    if (basename(data) !== 'data' || canonical(dirname(dirname(data))) !== canonical(root)
      || !basename(dirname(data)).startsWith('flowboard-pbi036-')) throw new Error();
    if ((await readFile(join(data, 'PG_VERSION'), 'utf8')).trim() !== '18') throw new Error();
    const identity = pidIdentity(await readFile(join(data, 'postmaster.pid'), 'utf8'), data, port);
    process.kill(identity.pid, 0);
    const expected = await realpath(join(bin, process.platform === 'win32' ? 'postgres.exe' : 'postgres'));
    if (process.platform === 'win32') {
      // Only the freshly created cluster's PID. No command lines, environment or secrets are returned.
      const script = `$ErrorActionPreference='Stop'; $p=Get-Process -Id ${identity.pid}; `
        + `$s=@(Get-NetTCPConnection -State Listen -LocalPort ${port}); `
        + `@{path=$p.Path; owned=($s.Count -gt 0 -and @($s | Where-Object { $_.OwningProcess -ne ${identity.pid} -or $_.LocalAddress -ne '127.0.0.1' }).Count -eq 0)} | ConvertTo-Json -Compress`;
      const result = await exec(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
        { windowsHide: true, timeout: 10000, env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } });
      const evidence = JSON.parse(result.stdout);
      if (evidence.owned !== true || canonical(await realpath(evidence.path)) !== canonical(expected)) throw new Error();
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
  } catch { throw new BackupError('UNSAFE_DESTINATION'); }
}
