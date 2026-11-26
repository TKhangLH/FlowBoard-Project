import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chmod, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { BackupError } from '../backup/core.js';
import { isolatedEnvironment } from './config.js';
const exec = promisify(execFile);

// pg_restore --list reads the TOC. No SQL extraction, execution, database or libpq environment.
export async function inspectStorageArchive(bytes: Buffer, bin: string) {
  if (!bin || bytes.subarray(0, 5).toString() !== 'PGDMP') throw new BackupError('ARCHIVE_FORMAT');
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'flowboard-storage-preflight-'));
  let failure: BackupError | undefined;
  try {
    await chmod(directory, 0o700);
    const path = join(directory, 'archive.dump');
    await writeFile(path, bytes, { mode: 0o600 });
    const executable = join(bin, process.platform === 'win32' ? 'pg_restore.exe' : 'pg_restore');
    const options = { env: isolatedEnvironment(process.env, false), windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 };
    const version = await exec(executable, ['--version'], options);
    if (!/\(PostgreSQL\) 18\./.test(version.stdout)) throw new BackupError('PG_VERSION_MISMATCH');
    const result = await exec(executable, ['--list', path], options);
    const source = /Dumped from database version: (\d+)\./.exec(result.stdout);
    const dumper = /Dumped by pg_dump version: (\d+)\./.exec(result.stdout);
    if (!source || !dumper || Number(source[1]) > 18 || Number(dumper[1]) > 18) throw new BackupError('PG_VERSION_MISMATCH');
    for (const line of result.stdout.split('\n')) {
      if (/; \d+ \d+ EXTENSION /.test(line) && !/ EXTENSION - plpgsql\s/.test(line)) throw new BackupError('EXTENSION_UNSUPPORTED');
    }
  } catch (error) {
    failure = error instanceof BackupError ? error : new BackupError('ARCHIVE_INSPECTION_FAILED');
  }
  // Cleanup has priority over inspection failure, without throwing from a finally block.
  try {
    const actual = await realpath(directory);
    if (actual !== directory || dirname(actual) !== root || !basename(actual).startsWith('flowboard-storage-preflight-')) throw new Error();
    await rm(actual, { recursive: true });
  } catch { throw new BackupError('CLEANUP_FAILED'); }
  if (failure) throw failure;
}
