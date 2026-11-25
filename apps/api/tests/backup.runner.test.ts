import { expect, it, vi } from 'vitest';
import { access, writeFile } from 'node:fs/promises';
import { runBackup } from '../src/backup/runner.js';
import { config, objectKey } from '../src/backup/core.js';

const cfg = () => config({ BACKUP_ENVIRONMENT: 'staging', BACKUP_DB_URL: 'postgresql://fake@localhost/fake',
  BACKUP_STORAGE_ENDPOINT: 'https://example.invalid', BACKUP_STORAGE_TOKEN: 'fake', BACKUP_STORAGE_BUCKET: 'backups',
  ATTACHMENT_BUCKET: 'attachments', BACKUP_STORAGE_PREFIX: 'db', GITHUB_RUN_ID: '12', GITHUB_RUN_ATTEMPT: '1', BACKUP_RETENTION_COUNT: '1' });
function fixture(failure?: string) {
  let path = '';
  const c = cfg();
  const old = objectKey(c.prefix, c.environment, new Date('2026-01-01T00:00:00Z'), '1', '1');
  const storage = { initialize: vi.fn(async () => {}), upload: vi.fn(async () => {}),
    verify: vi.fn(async () => {}), mark: vi.fn(async () => {}),
    verifiedKeys: vi.fn(async () => [old, objectKey(c.prefix, c.environment, new Date('2026-11-25T00:00:00Z'), '12', '1')]),
    remove: vi.fn(async () => {}) };
  const pg = { precheck: vi.fn(async () => {}), dump: vi.fn(async (file: string) => { path = file; await writeFile(file, 'synthetic archive'); }), validate: vi.fn(async () => {}) };
  const stages = { PRECHECK: pg.precheck, DUMP: pg.dump, VALIDATION: pg.validate, UPLOAD: storage.upload,
    VERIFY: storage.verify, RETENTION: storage.verifiedKeys, DELETE: storage.remove, MARK: storage.mark };
  if (failure) stages[failure as keyof typeof stages].mockRejectedValueOnce(new Error('fake-secret'));
  return { c, pg, storage, path: () => path };
}
it('verifies before publishing marker and pruning, then cleans plaintext', async () => {
  const f = fixture();
  const report = await runBackup(f.c, f.pg, f.storage, new Date('2026-11-25T00:00:00Z'));
  expect(report.deleted).toBe(1);
  expect(f.storage.verify.mock.invocationCallOrder[0]).toBeLessThan(f.storage.mark.mock.invocationCallOrder[0]);
  expect(f.storage.mark.mock.invocationCallOrder[0]).toBeLessThan(f.storage.remove.mock.invocationCallOrder[0]);
  await expect(access(f.path())).rejects.toThrow();
});
it.each(['PRECHECK', 'DUMP', 'VALIDATION', 'UPLOAD', 'VERIFY', 'MARK', 'RETENTION', 'DELETE'])('fails safely at %s', async stage => {
  const f = fixture(stage);
  await expect(runBackup(f.c, f.pg, f.storage, new Date('2026-11-25T00:00:00Z'))).rejects.toThrow(/^FAILED /);
  if (stage !== 'DELETE') expect(f.storage.remove).not.toHaveBeenCalled();
  if (f.path()) await expect(access(f.path())).rejects.toThrow();
});
it('rejects empty archive before upload', async () => {
  const f = fixture(); f.pg.dump.mockImplementation(async file => { await writeFile(file, ''); });
  await expect(runBackup(f.c, f.pg, f.storage)).rejects.toThrow('VALIDATION');
  expect(f.storage.upload).not.toHaveBeenCalled();
});
it('refuses pruning if newly verified key is not in retained set', async () => {
  const f = fixture(); f.storage.verifiedKeys.mockResolvedValue([]);
  await expect(runBackup(f.c, f.pg, f.storage)).rejects.toThrow('NEW_BACKUP_NOT_RETAINED');
  expect(f.storage.remove).not.toHaveBeenCalled();
});
