import { BackupError } from '../backup/core.js';
import { SupabaseBackupStorage } from '../backup/storage.js';
import { safeReport, destination } from './core.js';
import { PostgresRestore } from './pg.js';
import { runRestore } from './runner.js';
import { apiSmoke } from './smoke.js';

// No dotenv, source database connection, dump, upload, retention or delete.
let pg: PostgresRestore | undefined;
try {
  const env = process.env;
  const required = (key: string) => {
    const value = env[key]; if (!value || value.trim() !== value) throw new BackupError('CONFIGURATION'); return value;
  };
  const uri = required('RESTORE_DB_URL'), id = required('RESTORE_DISPOSABLE_ID');
  destination(uri, id);
  const endpoint = new URL(required('BACKUP_STORAGE_ENDPOINT'));
  const bucket = required('BACKUP_STORAGE_BUCKET'), attachments = required('ATTACHMENT_BUCKET');
  const prefix = required('BACKUP_STORAGE_PREFIX'), environment = required('BACKUP_ENVIRONMENT');
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash
    || !/^[a-zA-Z0-9_-]+$/.test(bucket) || bucket === attachments
    || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix) || !['prod','staging'].includes(environment)
    || env.BACKUP_ENCRYPTION_KEY_REF) throw new BackupError('CONFIGURATION');
  const source = { prefix: `${prefix}/${environment}/`, environment };
  const storage = new SupabaseBackupStorage(endpoint.origin, required('BACKUP_STORAGE_TOKEN'), bucket, source.prefix, environment);
  pg = new PostgresRestore(uri, id, required('RESTORE_DATA_DIRECTORY'), required('BACKUP_PG_BIN'));
  // Verify identity before reading any archive from storage.
  await pg.guard();
  const account = env.RESTORE_TEST_EMAIL && env.RESTORE_TEST_PASSWORD ? { email: env.RESTORE_TEST_EMAIL, password: env.RESTORE_TEST_PASSWORD } : undefined;
  const report = await runRestore(source, storage, pg, apiSmoke(pg.pool, uri, account));
  console.log(JSON.stringify(report));
  if (report.status !== 'PASS') process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify(safeReport('FAIL', error))); process.exitCode = 1;
} finally {
  try { await pg?.close(); } catch { console.log(JSON.stringify({ status: 'FAIL', code: 'CLOSE_FAILED' })); process.exitCode = 1; }
}
