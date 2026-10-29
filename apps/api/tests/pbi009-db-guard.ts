import { requireIsolatedDatabase } from '../src/db/safety.js';

/** Only the dedicated launcher-created, UUID-named disposable database.
 * Never inspect DATABASE_URL, PG* variables or .env files. */
export function requireDisposableBoardDatabase(env: NodeJS.ProcessEnv) {
  const runId = env.PBI009_DISPOSABLE_ID;
  const raw = env.PBI009_TEST_DATABASE_URL;
  if (!runId || !/^[a-f0-9]{32}$/.test(runId) || !raw || env.PBI009_ALLOW_DISPOSABLE !== 'true') {
    throw new Error('PBI-009 disposable launcher and explicit guard required (values withheld)');
  }
  const connectionString = requireIsolatedDatabase({ NODE_ENV: env.NODE_ENV,
    AUTH_ALLOW_LOCAL_DATABASE: env.PBI009_ALLOW_DISPOSABLE, AUTH_TEST_DATABASE_URL: raw }, 'test');
  const url = new URL(connectionString);
  if (url.hostname !== '127.0.0.1' || url.username !== 'flowboard_disposable' || url.password
    || url.pathname !== `/flowboard_test_pbi009_${runId}` || !url.port) {
    throw new Error('PBI-009 database must belong to the loopback disposable launcher');
  }
  return { connectionString, runId };
}
