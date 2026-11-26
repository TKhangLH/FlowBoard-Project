import { expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { runRestore } from '../src/restore/runner.js';
import type { Smoke } from '../src/restore/runner.js';
import { BackupError } from '../src/backup/core.js';
const key = 'db/staging/flowboard_staging_2026-11-25T02-17-00Z_run-1_attempt-1.dump';
function fixture() {
  const bytes = Buffer.from('PGDMP synthetic');
  const counts = { users: 1, workspaces: 1, boards: 1, cards: 1 };
  const storage = { initialize: vi.fn(async () => {}), verifiedKeys: vi.fn(async () => [key]),
    readManifest: vi.fn(async () => ({ schemaVersion: 1, key, archiveBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' })),
    download: vi.fn(async () => bytes) };
  const pg = { inspect: vi.fn(async (_path: string) => counts), guard: vi.fn(async () => {}),
    restore: vi.fn(async (_path: string) => {}), verify: vi.fn(async () => counts), relations: vi.fn(async () => {}) };
  const smoke = vi.fn<Smoke>(async () => ({ status: 'PASS' }));
  return { storage, pg, smoke, run: () => runRestore({ prefix: 'db/staging/', environment: 'staging' }, storage, pg, smoke) };
}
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
