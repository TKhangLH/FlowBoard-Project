import { BackupError } from '../backup/core.js';
import { SupabaseBackupStorage } from '../backup/storage.js';
import { safeReport, destination } from './core.js';
import { PostgresRestore } from './pg.js';
import { runRestore } from './runner.js';
import { apiSmoke } from './smoke.js';
import { approvedArchive, storageConfiguration } from './config.js';
import type { RestoreStorage } from './runner.js';

// No dotenv, source database connection, dump, upload, retention or delete.
let pg: PostgresRestore | undefined;
let report: ReturnType<typeof safeReport> | Awaited<ReturnType<typeof runRestore>>;
try {
  const env = process.env;
  const required = (key: string) => {
    const value = env[key]; if (!value || value.trim() !== value) throw new BackupError('CONFIGURATION'); return value;
  };
  const uri = required('RESTORE_DB_URL'), id = required('RESTORE_DISPOSABLE_ID');
  destination(uri, id);
  const { endpoint, bucket, credentials, source } = storageConfiguration(env);
  const approved = approvedArchive(env, source);
  const adapter = new SupabaseBackupStorage(endpoint, credentials, bucket, source.prefix, source.environment);
  // Expose only read methods. PBI004's write/retention contract remains unchanged.
  const storage: RestoreStorage = { initialize: () => adapter.initialize(), verifiedKeys: () => adapter.verifiedKeys(),
    readManifest: key => adapter.readManifest(key), download: key => adapter.download(key) };
  pg = new PostgresRestore(uri, id, required('RESTORE_DATA_DIRECTORY'), required('BACKUP_PG_BIN'));
  // Verify identity before reading any archive from storage.
  await pg.guard();
  const account = env.RESTORE_TEST_EMAIL && env.RESTORE_TEST_PASSWORD ? { email: env.RESTORE_TEST_EMAIL, password: env.RESTORE_TEST_PASSWORD } : undefined;
  report = await runRestore(source, storage, pg, apiSmoke(pg.pool, uri, account), approved);
} catch (error) {
  report = safeReport('FAIL', error);
}
try { await pg?.close(); } catch { report = { ...report, status: 'FAIL', code: 'CLOSE_FAILED' }; }
console.log(JSON.stringify(report));
if (report.status !== 'PASS') process.exitCode = 1;
