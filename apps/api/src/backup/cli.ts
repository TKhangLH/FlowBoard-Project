import { config, safeFailure } from './core.js';
import { PostgresBackup } from './pg.js';
import { SupabaseBackupStorage } from './storage.js';
import { runBackup } from './runner.js';
import { report } from './report.js';

process.umask(0o077);
let stage = 'CONFIGURATION';
let run = 'unknown';
try {
  const c = config(process.env);
  run = c.run;
  stage = 'RUNNER';
  const result = await runBackup(c, new PostgresBackup(c.db, process.env.BACKUP_PG_BIN),
    new SupabaseBackupStorage(c.endpoint, c.token, c.bucket, c.prefix, c.environment));
  await report(`SUCCESS run=${run} environment=${c.environment} bytes=${result.bytes} sha256=${result.sha256} retained=${result.retained} deleted=${result.deleted}`, process.env);
} catch (error) {
  process.exitCode = 1;
  const message = error instanceof Error && /^FAILED [A-Z]+ [A-Z0-9_]+$/.test(error.message)
    ? error.message : safeFailure(stage, error);
  try { await report(`${message} run=${run}`, process.env); }
  catch { console.error(`FAILED NOTIFY REPORT_FAILED run=${run}; original=${message}`); }
}
