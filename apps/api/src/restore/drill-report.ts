import { mkdir, mkdtemp, realpath, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { retention } from '../backup/core.js';
import { childOutput, type LauncherFailure } from './config.js';
import { tables } from './core.js';
import { isPostgresErrorCategory } from './postgres-error.js';
import { isSupabaseRole } from './disposable-roles.js';

type BackupSource = { prefix: string; environment: string };
const checkStatus = z.enum(['PASS', 'FAIL']);
const status = z.enum(['PASS', 'FAIL', 'BLOCKED']);
const count = z.number().int().nonnegative();
const timestamp = z.iso.datetime({ precision: 3 });
const restoreCodes = new Set([
  'CONFIGURATION', 'UNSAFE_DESTINATION', 'DESTINATION_UNAVAILABLE', 'DESTINATION_NOT_EMPTY',
  'PROCESS_INSPECTION_TIMEOUT', 'PROCESS_INSPECTION_FAILED', 'CLOSE_FAILED', 'CLEANUP_FAILED',
  'INTERNAL', 'NO_BACKUP', 'MARKER_INVALID', 'ARCHIVE_SIZE', 'ARCHIVE_CHECKSUM', 'ARCHIVE_FORMAT',
  'APPROVED_ARCHIVE_REQUIRED', 'APPROVED_ARCHIVE_CHECKSUM',
  'OBJECT_SCOPE', 'STORAGE_NETWORK', 'PRIVATE_BUCKET_REQUIRED', 'LIST_LIMIT', 'LIST_INVALID',
  'RESTORE_COMMAND_FAILED', 'PG_VERSION_MISMATCH', 'EXTENSION_UNSUPPORTED', 'EXTENSION_UNAVAILABLE',
  'EXTENSION_NOT_PRELOADED', 'VAULT_NOT_CONFIGURED', 'VAULT_VERIFICATION_FAILED', 'COUNTS_UNAVAILABLE',
  'COUNT_OVERFLOW', 'COUNT_MISMATCH', 'ORPHAN_DATA', 'AUTH_UNAVAILABLE',
]);
const restoreReport = z.object({
  status,
  code: z.string().transform(code => restoreCodes.has(code) || /^HTTP_[45]\d\d$/.test(code) ? code : 'INTERNAL').optional(),
  postgresError: z.custom(isPostgresErrorCategory).optional(),
  missingRole: z.custom(isSupabaseRole).optional(),
  stage: z.enum(['DISCOVERY', 'VALIDATION', 'SAFETY', 'RESTORE', 'VERIFICATION', 'API_AUTH']).optional(),
  backupKey: z.string().max(1024).optional(),
  startedAt: timestamp.optional(),
  endedAt: timestamp.optional(),
  durationMs: count.optional(),
  restoreStartedAt: timestamp.optional(),
  restoreEndedAt: timestamp.optional(),
  restoreDurationMs: count.optional(),
  tables: z.array(z.object({ table: z.enum(tables), expected: count, actual: count.nullable(), status: checkStatus }))
    .length(tables.length).refine(rows => new Set(rows.map(row => row.table)).size === tables.length
      && rows.every(row => (row.actual === row.expected) === (row.status === 'PASS'))).optional(),
  smoke: z.object({
    status, health: checkStatus.optional(), login: checkStatus.optional(),
    profile: checkStatus.optional(), business: status.optional(),
  }).optional(),
});

export type RestoreEvidence = z.infer<typeof restoreReport>;
type Cleanup = LauncherFailure['cleanup'];
export type DrillOutcome = { cleanup: Cleanup; restore?: RestoreEvidence; failure?: Pick<LauncherFailure, 'stage' | 'code'> };
const outcome = z.object({
  cleanup: z.enum(['VERIFIED', 'NOT_CREATED', 'UNVERIFIED']),
  restore: z.unknown().optional(),
  failure: z.unknown().optional(),
});

function parseJson(stdout: string): unknown {
  try { return JSON.parse(stdout); } catch { return undefined; }
}

function safeEvidence(value: unknown, source: BackupSource): RestoreEvidence | undefined {
  const parsed = restoreReport.safeParse(value);
  if (!parsed.success) return;
  const report = parsed.data;
  if (report.postgresError !== undefined && (report.code !== 'RESTORE_COMMAND_FAILED' || report.status !== 'FAIL')) return;
  if (report.missingRole !== undefined && report.postgresError !== 'MISSING_ROLE') return;
  if (report.backupKey !== undefined && retention([report.backupKey], source.prefix, source.environment, 1).keep.length !== 1) return;
  if (report.status === 'PASS' && (report.code || report.stage !== 'API_AUTH' || !report.backupKey
    || !report.startedAt || !report.endedAt || report.durationMs === undefined
    || !report.restoreStartedAt || !report.restoreEndedAt || report.restoreDurationMs === undefined
    || !report.tables?.every(row => row.status === 'PASS') || report.smoke?.status !== 'PASS'
    || report.smoke.health !== 'PASS' || report.smoke.login !== 'PASS'
    || report.smoke.profile !== 'PASS' || report.smoke.business !== 'PASS')) return;
  return report;
}

export function readRestoreEvidence(stdout: string, source: BackupSource) {
  return safeEvidence(parseJson(stdout), source);
}

export function readDrillOutcome(stdout: string, source: BackupSource): DrillOutcome | undefined {
  const parsed = outcome.safeParse(parseJson(stdout));
  if (!parsed.success) return;
  const { cleanup, restore, failure } = parsed.data;
  const evidence = restore === undefined ? undefined : safeEvidence(restore, source);
  if (restore !== undefined && !evidence) return;
  if (failure !== undefined) {
    const diagnostic = childOutput(JSON.stringify({ ...failure as object, status: 'FAIL', cleanup }));
    if (!diagnostic || !('cleanup' in diagnostic)) return;
    return { cleanup, restore: evidence, failure: { stage: diagnostic.stage, code: diagnostic.code } };
  }
  if (evidence && cleanup === 'VERIFIED') return { cleanup, restore: evidence };
}

export async function saveDrillReport(root: string, report: { status: 'PASS' | 'FAIL' | 'BLOCKED';
  cleanup: Cleanup; restore?: RestoreEvidence; failure?: { stage: string; code: string } }) {
  const apiRoot = await realpath(root);
  const cache = join(apiRoot, '.cache');
  await mkdir(cache, { recursive: true, mode: 0o700 });
  if (await realpath(cache) !== cache) throw new Error('Unsafe report directory');
  const reports = join(cache, 'pbi036-reports');
  await mkdir(reports, { recursive: true, mode: 0o700 });
  if (await realpath(reports) !== reports) throw new Error('Unsafe report directory');
  const directory = await mkdtemp(join(reports, 'drill-'));
  const temporary = join(directory, 'report.tmp');
  const output = join(directory, 'report.json');
  await writeFile(temporary, JSON.stringify({ schemaVersion: 1, ...report }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  await rename(temporary, output);
  return output;
}
