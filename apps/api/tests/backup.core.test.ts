import { describe, expect, it } from 'vitest';
import { config, objectKey, retention, retry, safeFailure, BackupError } from '../src/backup/core.js';

export const fakeEnv = () => ({ BACKUP_ENVIRONMENT: 'staging', BACKUP_DB_URL: 'postgresql://fake:fake@localhost/fake',
  BACKUP_STORAGE_ENDPOINT: 'https://example.invalid', BACKUP_STORAGE_TOKEN: 'synthetic-token',
  BACKUP_STORAGE_BUCKET: 'db-backups', ATTACHMENT_BUCKET: 'attachments', BACKUP_STORAGE_PREFIX: 'db',
  GITHUB_RUN_ID: '12', GITHUB_RUN_ATTEMPT: '1' });
describe('backup contract', () => {
  it('defaults retention to three', () => expect(config(fakeEnv()).count).toBe(3));
  it.each(['0', '-1', '1.5', 'abc', '', '9007199254740992'])('rejects retention %s', value => {
    expect(() => config({ ...fakeEnv(), BACKUP_RETENTION_COUNT: value })).toThrow();
  });
  it.each(['/', '', '../db', 'a//b', 'a/../b'])('rejects unsafe prefix %s', value => {
    expect(() => config({ ...fakeEnv(), BACKUP_STORAGE_PREFIX: value })).toThrow();
  });
  it('requires separate bucket, credentials and allowed environment', () => {
    for (const changes of [{ BACKUP_STORAGE_BUCKET: 'attachments' }, { ATTACHMENT_BUCKET: '' },
      { BACKUP_DB_URL: '' }, { BACKUP_STORAGE_TOKEN: '' }, { BACKUP_ENVIRONMENT: 'other' }]) {
      expect(() => config({ ...fakeEnv(), ...changes })).toThrow();
    }
  });
  it.each([
    ['BACKUP_DB_URL', 'postgresql://fake:synthetic#password@localhost/fake'],
    ['BACKUP_STORAGE_ENDPOINT', 'https://[invalid-synthetic-host'],
  ])('reports a malformed %s without logging its value', (key, value) => {
    expect.assertions(1);
    try {
      config({ ...fakeEnv(), [key]: value });
    } catch (error) {
      expect(safeFailure('CONFIGURATION', error)).toBe(`FAILED CONFIGURATION INVALID_${key}`);
    }
  });
  const key = (day: number, run = '12') => objectKey('db/staging/', 'staging', new Date(`2026-11-${String(day).padStart(2, '0')}T02:17:00Z`), run, '1');
  it('includes attempt in deterministic UTC key', () => expect(key(25)).toBe('db/staging/flowboard_staging_2026-11-25T02-17-00Z_run-12_attempt-1.dump'));
  it.each([0, 1, 2, 3, 4, 7])('retains newest three of %i', count => {
    const keys = Array.from({ length: count }, (_, i) => key(i + 1));
    expect(retention(keys, 'db/staging/', 'staging', 3).remove).toEqual(keys.slice(0, Math.max(0, count - 3)).reverse());
  });
  it('ignores other environments, invalid dates, manifests and foreign names', () => {
    const foreign = ['db/prod/x.dump', key(1) + '.verified.json', key(1).replace('2026-11-01', '2026-02-30'), 'db/staging/other.dump'];
    expect(retention([...foreign, key(2)], 'db/staging/', 'staging', 1).remove).toEqual([]);
  });
  it('sorts numeric run ids rather than lexicographically', () => {
    expect(retention([key(1, '9'), key(1, '10')], 'db/staging/', 'staging', 1).keep).toEqual([key(1, '10')]);
  });
  it('does not expose arbitrary error messages', () => {
    expect(safeFailure('DUMP', new Error('postgresql://fake:password@host token=synthetic-token'))).toBe('FAILED DUMP INTERNAL');
  });
  it('retries transient errors at most three times', async () => {
    let calls = 0;
    await expect(retry(async () => { calls++; throw new BackupError('HTTP_503', true); }, async () => {})).rejects.toThrow();
    expect(calls).toBe(3);
  });
  it('does not retry authorization errors', async () => {
    let calls = 0;
    await expect(retry(async () => { calls++; throw new BackupError('HTTP_403'); }, async () => {})).rejects.toThrow();
    expect(calls).toBe(1);
  });
});
