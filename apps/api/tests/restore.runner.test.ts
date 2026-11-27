import { expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { runRestore } from '../src/restore/runner.js';
import type { Smoke } from '../src/restore/runner.js';
import { BackupError } from '../src/backup/core.js';
const key = 'db/staging/flowboard_staging_2026-11-25T02-17-00Z_run-1_attempt-1.dump';
const bytes = Buffer.from('PGDMP synthetic');
const approved = { backupKey: key, sha256: createHash('sha256').update(bytes).digest('hex') };
function fixture() {
  const counts = { users: 1, workspaces: 1, boards: 1, cards: 1 };
  const storage = { initialize: vi.fn(async () => {}), verifiedKeys: vi.fn(async () => [key]),
    readManifest: vi.fn(async () => ({ schemaVersion: 1, key, archiveBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' })),
    download: vi.fn(async () => bytes) };
  const pg = { inspect: vi.fn(async (_path: string) => counts), guard: vi.fn(async () => {}),
    restore: vi.fn(async (_path: string) => {}), verify: vi.fn(async () => counts), relations: vi.fn(async () => {}) };
  const smoke = vi.fn<Smoke>(async () => ({ status: 'PASS' }));
  return { storage, pg, smoke, run: (pin?: typeof approved) =>
    runRestore({ prefix: 'db/staging/', environment: 'staging' }, storage, pg, smoke, pin) };
}
it('reads only the approved archive even when Storage lists a newer backup', async () => {
  const f = fixture();
  f.storage.verifiedKeys.mockResolvedValue(['db/staging/flowboard_staging_2026-11-26T02-17-00Z_run-2_attempt-1.dump', key]);
  expect(await f.run(approved)).toMatchObject({ status: 'PASS', backupKey: key });
  expect(f.storage.verifiedKeys).not.toHaveBeenCalled();
  expect(f.storage.readManifest).toHaveBeenCalledExactlyOnceWith(key);
  expect(f.storage.download).toHaveBeenCalledExactlyOnceWith(key);
});
it('fails when the approved archive is missing without selecting another', async () => {
  const f = fixture();
  f.storage.readManifest.mockRejectedValue(new BackupError('HTTP_404'));
  expect(await f.run(approved)).toMatchObject({ status: 'FAIL', code: 'HTTP_404', backupKey: key });
  expect(f.storage.verifiedKeys).not.toHaveBeenCalled();
  expect(f.storage.download).not.toHaveBeenCalled();
  expect(f.pg.restore).not.toHaveBeenCalled();
});
it('rejects a manifest with a non-approved SHA-256 before downloading', async () => {
  const f = fixture();
  expect(await f.run({ ...approved, sha256: '0'.repeat(64) }))
    .toMatchObject({ status: 'FAIL', code: 'APPROVED_ARCHIVE_CHECKSUM', backupKey: key });
  expect(f.storage.download).not.toHaveBeenCalled();
  expect(f.pg.restore).not.toHaveBeenCalled();
});
it('rejects modified bytes even when the manifest has the approved SHA-256', async () => {
  const f = fixture();
  f.storage.download.mockResolvedValue(Buffer.from('PGDMP modified!'));
  expect(await f.run(approved)).toMatchObject({ status: 'FAIL', code: 'ARCHIVE_CHECKSUM', backupKey: key });
  expect(f.pg.inspect).not.toHaveBeenCalled();
  expect(f.pg.restore).not.toHaveBeenCalled();
});
it('TC17/22/26–28/30 successful stages include timings and comparisons', async () => {
  const f = fixture(); const report = await f.run();
  expect(report.status).toBe('PASS'); expect(report.tables).toHaveLength(4);
  expect(report.durationMs).toBeGreaterThanOrEqual(0); expect(report.startedAt).toBeTruthy(); expect(report.endedAt).toBeTruthy();
  expect(f.pg.guard).toHaveBeenCalledTimes(2); expect(f.smoke).toHaveBeenCalledOnce();
});
it.each(['initialize', 'verifiedKeys', 'readManifest', 'download'] as const)('TC03/04/05 storage %s failure prevents all DB writes', async method => {
  const f = fixture(); f.storage[method].mockRejectedValue(new BackupError('STORAGE_TEST_FAILURE'));
  expect((await f.run()).status).toBe('FAIL'); expect(f.pg.restore).not.toHaveBeenCalled();
});
it('TC05 corrupt newest fails without fallback', async () => {
  const f = fixture(); f.storage.download.mockResolvedValue(Buffer.from('corrupt'));
  expect((await f.run()).status).toBe('FAIL'); expect(f.storage.download).toHaveBeenCalledOnce(); expect(f.pg.restore).not.toHaveBeenCalled();
});
it.each(['inspect', 'guard', 'restore', 'verify', 'relations'] as const)('TC10/14/18–21/23 %s failure cannot report PASS', async method => {
  const f = fixture(); f.pg[method].mockRejectedValue(new Error('secret raw failure'));
  const report = await f.run(); expect(report.status).toBe('FAIL'); expect(JSON.stringify(report)).not.toContain('secret');
  expect(f.smoke).not.toHaveBeenCalled();
});
it('TC24 counts mismatch stops before API', async () => {
  const f = fixture(); f.pg.verify.mockResolvedValue({ users: 2, workspaces: 1, boards: 1, cards: 1 });
  const report = await f.run(); expect(report.status).toBe('FAIL'); expect(report.tables?.[0].status).toBe('FAIL');
  expect(f.smoke).not.toHaveBeenCalled();
});
it('TC25 missing evidence is BLOCKED before restore', async () => {
  const f = fixture(); f.pg.inspect.mockRejectedValue(new BackupError('COUNTS_UNAVAILABLE'));
  expect((await f.run()).status).toBe('BLOCKED'); expect(f.pg.restore).not.toHaveBeenCalled();
});
it('TC29 missing auth dependency is BLOCKED', async () => {
  const f = fixture(); f.smoke.mockResolvedValue({ status: 'BLOCKED' });
  expect((await f.run()).status).toBe('BLOCKED');
});
