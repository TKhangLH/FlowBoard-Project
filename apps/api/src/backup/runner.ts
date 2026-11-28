import { mkdtemp, chmod, stat, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { BackupError, type BackupConfig, objectKey, retention, safeFailure } from './core.js';

export interface PgBackup {
  precheck(): Promise<void>;
  dump(path: string, captureSnapshot?: boolean): Promise<void | SnapshotEvidence>;
  validate(path: string): Promise<void>;
}
export interface SnapshotEvidence {
  users: number;
  workspaces: number;
  boards: number;
  cards: number;
  vaultHasRows: boolean | 'UNKNOWN';
}
export interface Manifest { schemaVersion: 1; key: string; archiveBytes: number; sha256: string; archiveFormat: 'pg_dump-custom'; encrypted: false; status: 'verified' }
export interface BackupStorage {
  initialize(): Promise<void>;
  upload(key: string, bytes: Buffer): Promise<void>;
  verify(key: string, manifest: Manifest): Promise<void>;
  mark(key: string, manifest: Manifest): Promise<void>;
  verifiedKeys(): Promise<string[]>;
  remove(key: string): Promise<void>;
}
async function cleanup(directory: string, root: string) {
  const actual = await realpath(directory);
  if (actual !== directory || dirname(actual) !== root || !basename(actual).startsWith('flowboard-backup-')) throw new Error('FAILED CLEANUP SCOPE');
  await rm(actual, { recursive: true, force: true }).catch(() => { throw new Error('FAILED CLEANUP REMOVE'); });
}
export async function runBackup(c: BackupConfig, pg: PgBackup, storage: BackupStorage, date = new Date(), captureSnapshot = false) {
  let stage = 'PRECHECK';
  let directory: string | undefined;
  const root = await realpath(tmpdir());
  try {
    await storage.initialize();
    await pg.precheck();
    directory = await mkdtemp(join(root, 'flowboard-backup-'));
    await chmod(directory, 0o700);
    const path = join(directory, 'archive.dump');
    stage = 'DUMP';
    const snapshot = await (captureSnapshot ? pg.dump(path, true) : pg.dump(path));
    if (captureSnapshot && !snapshot) throw new BackupError('SNAPSHOT_EVIDENCE_MISSING');
    stage = 'VALIDATION';
    await chmod(path, 0o600);
    if ((await stat(path)).size < 1) throw new BackupError('EMPTY_ARCHIVE');
    await pg.validate(path);
    const bytes = await readFile(path);
    const key = objectKey(c.prefix, c.environment, date, c.run, c.attempt);
    const manifest: Manifest = { schemaVersion: 1, key, archiveBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' };
    stage = 'UPLOAD';
    await storage.upload(key, bytes);
    stage = 'VERIFY';
    await storage.verify(key, manifest);
    await storage.mark(key, manifest);
    stage = 'RETENTION';
    const plan = retention(await storage.verifiedKeys(), c.prefix, c.environment, c.count);
    if (!plan.keep.includes(key)) throw new BackupError('NEW_BACKUP_NOT_RETAINED');
    for (const old of plan.remove) await storage.remove(old);
    return { status: 'SUCCESS', key, bytes: bytes.length, sha256: manifest.sha256,
      retained: plan.keep.length, deleted: plan.remove.length, snapshot: snapshot || undefined };
  } catch (error) {
    throw new Error(safeFailure(stage, error));
  } finally {
    if (directory) {
      // Only the fresh, canonical child of the OS temp root can be removed.
      await cleanup(directory, root);
    }
  }
}
