import { afterAll, expect, it } from 'vitest';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { readDrillOutcome, readRestoreEvidence, saveDrillReport } from '../src/restore/drill-report.js';
import { tables } from '../src/restore/core.js';

const source = { prefix: 'fake/staging/', environment: 'staging' };
const startedAt = '2026-11-25T02:17:00.000Z';
const endedAt = '2026-11-25T02:17:01.000Z';
const synthetic = {
  status: 'PASS', stage: 'API_AUTH',
  backupKey: source.prefix + 'flowboard_staging_2026-11-25T02-17-00Z_run-10_attempt-1.dump',
  startedAt, endedAt, durationMs: 1000, restoreStartedAt: startedAt, restoreEndedAt: endedAt, restoreDurationMs: 850,
  tables: tables.map(table => ({ table, expected: 2, actual: 2, status: 'PASS' })),
  smoke: { status: 'PASS', health: 'PASS', login: 'PASS', profile: 'PASS', business: 'PASS' },
};

let root: string | undefined;
afterAll(async () => {
  if (!root) return;
  const actual = await realpath(root);
  if (actual !== root || dirname(actual) !== await realpath(tmpdir()) || !basename(actual).startsWith('pbi036-report-test-')) {
    throw new Error('Unexpected temporary report directory');
  }
  await rm(actual, { recursive: true });
});

it('persists unique reports and strips unexpected fields at every level', async () => {
  const token = 'synthetic-secret';
  const polluted = { ...synthetic, token, uri: 'postgresql://synthetic:secret@host/database',
    smoke: { ...synthetic.smoke, token }, tables: synthetic.tables.map(row => ({ ...row, token })) };
  const evidence = readRestoreEvidence(JSON.stringify(polluted), source);
  expect(evidence).toEqual(synthetic);
  const result = readDrillOutcome(JSON.stringify({ cleanup: 'VERIFIED', restore: polluted, token }), source);
  expect(result).toEqual({ cleanup: 'VERIFIED', restore: synthetic });
  root = await mkdtemp(join(await realpath(tmpdir()), 'pbi036-report-test-'));
  const report = { status: 'PASS' as const, ...result! };
  const paths = await Promise.all([saveDrillReport(root, report), saveDrillReport(root, report)]);
  expect(paths[0]).not.toBe(paths[1]);
  for (const path of paths) {
    const content = await readFile(path, 'utf8');
    expect(JSON.parse(content)).toEqual({ schemaVersion: 1, ...report });
    expect(content).not.toContain(token);
    expect(content).not.toContain('postgresql:');
  }
});

it('rejects unsafe keys, unknown API results and incomplete success reports', () => {
  for (const change of [
    { backupKey: 'https://invalid.example/synthetic-secret' },
    { backupKey: synthetic.backupKey.replace('fake/', 'other/') },
    { smoke: { ...synthetic.smoke, login: 'synthetic-secret' } },
    { smoke: undefined },
    { tables: synthetic.tables.map(row => ({ ...row, table: 'users' })) },
    { restoreDurationMs: -1 },
  ]) expect(readRestoreEvidence(JSON.stringify({ ...synthetic, ...change }), source)).toBeUndefined();
  expect(readRestoreEvidence('unstructured output', source)).toBeUndefined();
});

it('keeps partial blocked and failed evidence and distinguishes unverified cleanup', () => {
  const blocked = { status: 'BLOCKED', stage: 'API_AUTH', backupKey: synthetic.backupKey,
    smoke: { status: 'BLOCKED', business: 'BLOCKED' } };
  expect(readDrillOutcome(JSON.stringify({ cleanup: 'VERIFIED', restore: blocked }), source))
    .toEqual({ cleanup: 'VERIFIED', restore: blocked });
  expect(readRestoreEvidence(JSON.stringify({ status: 'FAIL', code: 'SYNTHETIC_SECRET' }), source))
    .toEqual({ status: 'FAIL', code: 'INTERNAL' });
  const failure = { stage: 'cleanup', code: 'CLEANUP_FAILED' };
  expect(readDrillOutcome(JSON.stringify({ cleanup: 'UNVERIFIED', failure, restore: synthetic }), source))
    .toEqual({ cleanup: 'UNVERIFIED', failure, restore: synthetic });
  expect(readDrillOutcome(JSON.stringify({ cleanup: 'UNVERIFIED', restore: synthetic }), source)).toBeUndefined();
});

it('accepts only a fixed PostgreSQL category associated with a restore command failure', () => {
  const diagnostic = { status: 'FAIL', code: 'RESTORE_COMMAND_FAILED', stage: 'RESTORE', postgresError: 'MISSING_ROLE' };
  expect(readRestoreEvidence(JSON.stringify({ ...diagnostic, stderr: 'synthetic-secret' }), source)).toEqual(diagnostic);
  expect(readRestoreEvidence(JSON.stringify({ ...diagnostic, postgresError: 'synthetic-secret' }), source)).toBeUndefined();
  expect(readRestoreEvidence(JSON.stringify({ ...diagnostic, code: 'NO_BACKUP' }), source)).toBeUndefined();
  const publicRole = { ...diagnostic, missingRole: 'authenticated' };
  expect(readRestoreEvidence(JSON.stringify(publicRole), source)).toEqual(publicRole);
  expect(readRestoreEvidence(JSON.stringify({ ...publicRole, missingRole: 'synthetic-private-role' }), source)).toBeUndefined();
  expect(readRestoreEvidence(JSON.stringify({ ...publicRole, postgresError: 'MISSING_OBJECT' }), source)).toBeUndefined();
});
