import { expect, it } from 'vitest';
import { approvedArchive, isolatedEnvironment, storageConfiguration, childOutput } from '../src/restore/config.js';
import { destination } from '../src/restore/core.js';
import { pidIdentity } from '../src/restore/identity.js';
import { syntheticStorageCredentials, syntheticStorageToken } from './restore.storage-fixture.js';

const valid = { BACKUP_STORAGE_ENDPOINT: 'https://example.supabase.co', ...syntheticStorageCredentials,
  BACKUP_STORAGE_BUCKET: 'flowboard-db-backups', BACKUP_STORAGE_PREFIX: 'database-backups', BACKUP_ENVIRONMENT: 'staging', ATTACHMENT_BUCKET: 'attachments' };
it('requires an exact Staging key and lowercase SHA-256 for an approved archive', () => {
  const { source } = storageConfiguration(valid);
  const backupKey = 'database-backups/staging/flowboard_staging_2026-11-25T02-17-00Z_run-1_attempt-1.dump';
  const sha256 = 'a'.repeat(64);
  const pin = { PBI036_APPROVED_BACKUP_KEY: backupKey, PBI036_APPROVED_BACKUP_SHA256: sha256 };
  expect(approvedArchive(isolatedEnvironment({ ...valid, ...pin }, true), source)).toEqual({ backupKey, sha256 });
  for (const change of [{ PBI036_APPROVED_BACKUP_KEY: undefined }, { PBI036_APPROVED_BACKUP_SHA256: undefined },
    { PBI036_APPROVED_BACKUP_KEY: backupKey + '.verified.json' },
    { PBI036_APPROVED_BACKUP_KEY: backupKey.replace('database-backups/', 'attachments/') },
    { PBI036_APPROVED_BACKUP_SHA256: 'g'.repeat(64) }]) {
    expect(() => approvedArchive({ ...pin, ...change }, source)).toThrow('APPROVED_ARCHIVE_REQUIRED');
  }
  expect(() => approvedArchive(pin, { prefix: 'database-backups/prod/', environment: 'prod' }))
    .toThrow('APPROVED_ARCHIVE_REQUIRED');
});
it('only passes explicitly allowed configuration and never loads shared database settings', () => {
  const polluted = { ...valid, PATH: 'synthetic-path', DATABASE_URL: 'remote-secret', AUTH_TEST_DATABASE_URL: 'remote-secret',
    BACKUP_DB_URL: 'remote-secret', AUTH_ALLOW_SHARED_DB: 'true', FLOWBOARD_TEST_USER_ALLOW_SHARED_DB: 'true',
    NODE_OPTIONS: '--import dotenv/config', PGSERVICE: 'remote', RESTORE_DB_URL: 'remote-secret',
    BACKUP_STORAGE_TOKEN: 'legacy-secret', SUPABASE_SERVICE_ROLE_KEY: 'service-secret' };
  expect(isolatedEnvironment(polluted, false)).toEqual({ PATH: 'synthetic-path' });
  expect(isolatedEnvironment(polluted, true)).toEqual({ ...valid, PATH: 'synthetic-path' });
});
it.each(Object.keys(valid))('rejects missing or empty Storage variable %s before network access', key => {
  for (const value of [undefined, '', ' ']) expect(() => storageConfiguration({ ...valid, [key]: value })).toThrow('CONFIGURATION');
});
it.each([
  { PBI036_STORAGE_PUBLISHABLE_KEY: 'sb_secret_synthetic' },
  { PBI036_STORAGE_PUBLISHABLE_KEY: syntheticStorageCredentials.PBI036_STORAGE_ACCESS_TOKEN },
  { PBI036_STORAGE_ACCESS_TOKEN: 'sb_secret_synthetic' },
  { PBI036_STORAGE_ACCESS_TOKEN: 'synthetic.invalid.signature' },
  { PBI036_STORAGE_ACCESS_TOKEN: syntheticStorageToken({ role: 'service_role' }) },
  { PBI036_STORAGE_ACCESS_TOKEN: syntheticStorageToken({ role: 'anon' }) },
  { PBI036_STORAGE_ACCESS_TOKEN: syntheticStorageToken({ sub: 'invalid' }) },
  { PBI036_STORAGE_ACCESS_TOKEN: syntheticStorageCredentials.PBI036_STORAGE_PUBLISHABLE_KEY },
])('rejects swapped, privileged or malformed Storage credentials (%#)', change => {
  expect(() => storageConfiguration({ ...valid, ...change })).toThrow('CONFIGURATION');
});
it('keeps the PBI004 prefix contract and rejects ambiguous endpoints, bucket collisions and encryption', () => {
  expect(storageConfiguration(valid).source.prefix).toBe('database-backups/staging/');
  for (const change of [{ BACKUP_STORAGE_ENDPOINT: 'http://example.invalid' }, { BACKUP_STORAGE_ENDPOINT: 'https://example.invalid/?x=1' },
    { ATTACHMENT_BUCKET: valid.BACKUP_STORAGE_BUCKET }, { BACKUP_ENCRYPTION_KEY_REF: 'unsupported' }]) {
    expect(() => storageConfiguration({ ...valid, ...change })).toThrow('CONFIGURATION');
  }
});
it.each(['db.example.invalid', 'db.synthetic.supabase.co', 'pooler.supabase.com', '127.0.0.1:55432'])('refuses remote or reserved target %s', host => {
  const id = 'a'.repeat(32);
  expect(() => destination(`postgresql://flowboard_disposable@${host.includes(':') ? host : host + ':5433'}/flowboard_restore_${id}`, id)).toThrow('UNSAFE_DESTINATION');
});
it('requires a matching local PID directory/port and running state', () => {
  const file = '123\n/synthetic/data\n1800000000\n5433\n\n127.0.0.1\n\nready\n';
  expect(pidIdentity(file, '/synthetic/data', 5433).pid).toBe(123);
  for (const bad of [file.replace('5433', '55432'), file.replace('/synthetic/data', '/shared/data'), file.replace('123', '0'), file.replace('ready', 'stopping'), '']) {
    expect(() => pidIdentity(bad, '/synthetic/data', 5433)).toThrow('UNSAFE_DESTINATION');
  }
});
it('never forwards untrusted child output, even JSON containing credentials', () => {
  const secret = 'synthetic-password';
  expect(childOutput(`raw ${secret}`)).toBeUndefined();
  expect(childOutput(JSON.stringify({ status: 'FAIL', code: secret }))).toBeUndefined();
  expect(childOutput(JSON.stringify({ status: 'FAIL', code: 'CONFIGURATION', password: secret }))).toBeUndefined();
  expect(childOutput(JSON.stringify({ status: 'FAIL', code: 'CONFIGURATION' }))).toEqual({ status: 'FAIL', code: 'CONFIGURATION' });
});
it('forwards only allowlisted launcher stages, codes and cleanup states', () => {
  const failure = { status: 'FAIL', stage: 'cluster process identity', code: 'PROCESS_INSPECTION_TIMEOUT', cleanup: 'UNVERIFIED' };
  expect(childOutput(JSON.stringify(failure))).toEqual(failure);
  for (const field of ['stage', 'code', 'cleanup']) {
    expect(childOutput(JSON.stringify({ ...failure, [field]: 'synthetic-password' }))).toBeUndefined();
  }
  expect(childOutput(JSON.stringify({ ...failure, stderr: 'synthetic-password' }))).toBeUndefined();
});
