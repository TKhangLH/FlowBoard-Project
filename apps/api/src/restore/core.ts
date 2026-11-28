import { createHash } from 'node:crypto';
import { BackupError, retention } from '../backup/core.js';
import { PostgresCommandError } from './postgres-error.js';
export const tables = ['users', 'workspaces', 'boards', 'cards'] as const;
export type Counts = Record<typeof tables[number], number>;
export function latest(keys: string[], prefix: string, environment: string) {
  const key = retention(keys, prefix, environment, 1).keep[0];
  if (!key) throw new BackupError('NO_BACKUP');
  return key;
}
export function checkArchiveManifest(key: string, value: unknown, approvedSha256?: string) {
  const m = value as Record<string, unknown> | null;
  if (!m || m.schemaVersion !== 1 || m.key !== key || m.status !== 'verified' || m.encrypted !== false
    || m.archiveFormat !== 'pg_dump-custom' || !Number.isSafeInteger(m.archiveBytes) || Number(m.archiveBytes) < 1
    || typeof m.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(m.sha256)) throw new BackupError('MARKER_INVALID');
  if (approvedSha256 !== undefined && m.sha256 !== approvedSha256) throw new BackupError('APPROVED_ARCHIVE_CHECKSUM');
  return { archiveBytes: Number(m.archiveBytes), sha256: m.sha256 };
}
export function checkArchiveBytes(bytes: Buffer, manifest: ReturnType<typeof checkArchiveManifest>) {
  if (!bytes.length || bytes.length !== manifest.archiveBytes) throw new BackupError('ARCHIVE_SIZE');
  if (createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) throw new BackupError('ARCHIVE_CHECKSUM');
  if (bytes.subarray(0, 5).toString() !== 'PGDMP') throw new BackupError('ARCHIVE_FORMAT');
}
export function checkArchive(key: string, value: unknown, bytes: Buffer) {
  checkArchiveBytes(bytes, checkArchiveManifest(key, value));
}
export function destination(uri: string, id: string) {
  try {
    const u = new URL(uri);
    if (!/^[a-f0-9]{32}$/.test(id) || !['postgres:', 'postgresql:'].includes(u.protocol)
      || u.hostname !== '127.0.0.1' || !u.port || u.port === '55432' || u.username !== 'flowboard_disposable'
      || u.pathname !== `/flowboard_restore_${id}` || u.search || u.hash) throw new Error();
    return u;
  } catch { throw new BackupError('UNSAFE_DESTINATION'); }
}
export function archiveCounts(sql: string): Counts {
  const counts: Partial<Counts> = {};
  let active: string | undefined;
  let count = 0;
  for (const line of sql.split(/\r?\n/)) {
    if (active !== undefined) {
      if (line === '\\.') {
        if (tables.includes(active as typeof tables[number])) {
          if (active in counts) throw new BackupError('COUNTS_UNAVAILABLE');
          counts[active as keyof Counts] = count;
        }
        active = undefined;
      } else count++;
      continue;
    }
    const match = /^COPY public\."?([a-z_]+)"? \(.+\) FROM stdin;$/.exec(line);
    if (match) { active = match[1]; count = 0; }
  }
  if (active !== undefined || tables.some(t => !Number.isSafeInteger(counts[t]))) throw new BackupError('COUNTS_UNAVAILABLE');
  return counts as Counts;
}
export function compareCounts(expected: Counts, actual: Partial<Counts>) {
  return tables.map(table => ({ table, expected: expected[table], actual: actual[table] ?? null,
    status: actual[table] === expected[table] ? 'PASS' as const : 'FAIL' as const }));
}
export function safeReport(status: 'FAIL' | 'BLOCKED', error: unknown) {
  const code = error instanceof BackupError && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'INTERNAL';
  if (!(error instanceof PostgresCommandError)) return { status, code };
  return { status, code, postgresError: error.postgresError, ...(error.missingRole ? { missingRole: error.missingRole } : {}) };
}
