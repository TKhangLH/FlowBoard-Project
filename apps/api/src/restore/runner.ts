import { mkdtemp, writeFile, chmod, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { BackupError } from '../backup/core.js';
import { checkArchiveBytes, checkArchiveManifest, compareCounts, latest, safeReport, type Counts } from './core.js';
import type { ApprovedArchive, RestoreSource } from './config.js';
export interface RestoreStorage {
  initialize(): Promise<void>; verifiedKeys(): Promise<string[]>;
  readManifest(key: string): Promise<unknown>; download(key: string): Promise<Buffer>;
}
export interface RestorePg {
  inspect(path: string): Promise<Counts>; guard(): Promise<void>; restore(path: string): Promise<void>;
  verify(): Promise<Partial<Counts>>; relations(): Promise<void>;
}
export interface SmokeResult { status: 'PASS' | 'FAIL' | 'BLOCKED'; health?: 'PASS' | 'FAIL'; login?: 'PASS' | 'FAIL'; profile?: 'PASS' | 'FAIL'; business?: 'PASS' | 'FAIL' | 'BLOCKED' }
export type Smoke = () => Promise<SmokeResult>;
export async function runRestore(source: RestoreSource, storage: RestoreStorage, pg: RestorePg, smoke: Smoke,
  approved?: ApprovedArchive) {
  const startedAt = new Date().toISOString(); const start = performance.now();
  let stage = 'DISCOVERY'; let directory: string | undefined;
  let tables: ReturnType<typeof compareCounts> | undefined;
  let backupKey: string | undefined;
  let smokeResult: SmokeResult | undefined;
  let restoreStartedAt: string | undefined; let restoreEndedAt: string | undefined; let restoreDurationMs: number | undefined;
  const root = await realpath(tmpdir());
  let result: { status: 'PASS' | 'FAIL' | 'BLOCKED'; code?: string; postgresError?: ReturnType<typeof safeReport>['postgresError'] };
  try {
    await storage.initialize();
    backupKey = approved?.backupKey ?? latest(await storage.verifiedKeys(), source.prefix, source.environment);
    stage = 'VALIDATION';
    const manifest = checkArchiveManifest(backupKey, await storage.readManifest(backupKey), approved?.sha256);
    const bytes = await storage.download(backupKey);
    checkArchiveBytes(bytes, manifest);
    directory = await mkdtemp(join(root, 'flowboard-restore-')); await chmod(directory, 0o700);
    const path = join(directory, 'archive.dump'); await writeFile(path, bytes, { mode: 0o600 });
    const expected = await pg.inspect(path);
    stage = 'SAFETY'; await pg.guard();
    stage = 'RESTORE'; await pg.guard();
    restoreStartedAt = new Date().toISOString(); const restoreStart = performance.now();
    try { await pg.restore(path); } finally {
      restoreEndedAt = new Date().toISOString(); restoreDurationMs = Math.round(performance.now() - restoreStart);
    }
    stage = 'VERIFICATION'; tables = compareCounts(expected, await pg.verify());
    if (tables.some(t => t.status !== 'PASS')) throw new BackupError('COUNT_MISMATCH');
    await pg.relations();
    stage = 'API_AUTH'; smokeResult = await smoke(); result = { status: smokeResult.status };
  } catch (error) {
    result = safeReport(error instanceof BackupError && ['COUNTS_UNAVAILABLE', 'EXTENSION_UNSUPPORTED', 'EXTENSION_UNAVAILABLE',
      'EXTENSION_NOT_PRELOADED', 'VAULT_NOT_CONFIGURED', 'AUTH_UNAVAILABLE'].includes(error.code) ? 'BLOCKED' : 'FAIL', error);
  }
  // All stage failures are converted above; cleanup runs for both success and failure.
  if (directory) {
    try {
      const actual = await realpath(directory);
      if (actual !== directory || dirname(actual) !== root || !basename(actual).startsWith('flowboard-restore-')) throw new Error();
      await rm(actual, { recursive: true });
    } catch { result = { status: 'FAIL', code: 'CLEANUP_FAILED' }; }
  }
  return { ...result, stage, backupKey, startedAt, endedAt: new Date().toISOString(), durationMs: Math.round(performance.now() - start),
    restoreStartedAt, restoreEndedAt, restoreDurationMs, tables, smoke: smokeResult };
}
