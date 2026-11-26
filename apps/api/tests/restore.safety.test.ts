import { expect, it } from 'vitest';
import { isolatedEnvironment, storageConfiguration, childOutput } from '../src/restore/config.js';
import { destination } from '../src/restore/core.js';
import { pidIdentity } from '../src/restore/identity.js';

const valid = { BACKUP_STORAGE_ENDPOINT: 'https://example.supabase.co', BACKUP_STORAGE_TOKEN: 'synthetic-token',
  BACKUP_STORAGE_BUCKET: 'flowboard-db-backups', BACKUP_STORAGE_PREFIX: 'database-backups', BACKUP_ENVIRONMENT: 'staging', ATTACHMENT_BUCKET: 'attachments' };
it('only passes explicitly allowed configuration and never loads shared database settings', () => {
  const polluted = { ...valid, PATH: 'synthetic-path', DATABASE_URL: 'remote-secret', AUTH_TEST_DATABASE_URL: 'remote-secret',
    BACKUP_DB_URL: 'remote-secret', AUTH_ALLOW_SHARED_DB: 'true', FLOWBOARD_TEST_USER_ALLOW_SHARED_DB: 'true',
    NODE_OPTIONS: '--import dotenv/config', PGSERVICE: 'remote', RESTORE_DB_URL: 'remote-secret' };
  expect(isolatedEnvironment(polluted, false)).toEqual({ PATH: 'synthetic-path' });
  expect(isolatedEnvironment(polluted, true)).toEqual({ ...valid, PATH: 'synthetic-path' });
});
it.each(Object.keys(valid))('rejects missing or empty Storage variable %s before network access', key => {
  for (const value of [undefined, '', ' ']) expect(() => storageConfiguration({ ...valid, [key]: value })).toThrow('CONFIGURATION');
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
