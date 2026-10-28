import pg from 'pg';
import { inspectDatabase } from '../src/db/inspect.js';
import { safeFailure } from '../src/diagnostics.js';
import { runReadOnlyCheck } from '../src/db/read-only-check.js';

async function main() {
  // Explicit opt-in: do not accidentally connect to an inherited/shared database.
  if (!process.env.DATABASE_URL || process.env.AUTH_DB_CHECK_ALLOW_CONNECT !== 'true') {
    console.error('DB check not run: supply DATABASE_URL and AUTH_DB_CHECK_ALLOW_CONNECT=true via process environment. Values withheld.');
    process.exitCode = 1;
    return;
  }
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL,
    max: 1, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  const result = await runReadOnlyCheck(pool, inspectDatabase, failure => {
    process.exitCode = 1;
    console.error(JSON.stringify({ event: 'db_check_failed', ...failure }));
  });
  if (result.report) console.log(JSON.stringify(result.report, null, 2));
  if (!result.ok) process.exitCode = 1;
}
main().catch(error => {
  console.error(JSON.stringify({ event: 'db_check_failed', ...safeFailure(error, 'db.inspect') }));
  process.exitCode = 1;
});
