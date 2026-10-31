import { requireIsolatedDatabase } from '../src/db/safety.js';

/** Unified factory for disposable database guards used by PBI-009 and PBI-011 launchers.
 * Only the dedicated launcher-created, UUID-named disposable database.
 * Never inspect DATABASE_URL, PG* variables or .env files. */
export function requireDisposableDatabase(env: NodeJS.ProcessEnv, options: {
  prefix: string;
  envKeys: { disposableId: string; testDatabaseUrl: string; allowDisposable: string };
}) {
  const runId = env[options.envKeys.disposableId];
  const raw = env[options.envKeys.testDatabaseUrl];
  if (!runId || !/^[a-f0-9]{32}$/.test(runId) || !raw || env[options.envKeys.allowDisposable] !== 'true') {
    throw new Error(`${options.prefix} disposable launcher and explicit guard required (values withheld)`);
  }
  const connectionString = requireIsolatedDatabase({
    NODE_ENV: env.NODE_ENV,
    AUTH_ALLOW_LOCAL_DATABASE: env[options.envKeys.allowDisposable],
    AUTH_TEST_DATABASE_URL: raw,
  }, 'test');
  const url = new URL(connectionString);
  if (url.hostname !== '127.0.0.1' || url.username !== 'flowboard_disposable' || url.password
    || url.pathname !== `/flowboard_test_${options.prefix}_${runId}` || !url.port) {
    throw new Error(`${options.prefix} database must belong to the loopback disposable launcher`);
  }
  return { connectionString, runId };
}

/** PBI-009 Board database guard — backward-compatible wrapper. */
export function requireDisposableBoardDatabase(env: NodeJS.ProcessEnv) {
  return requireDisposableDatabase(env, {
    prefix: 'pbi009',
    envKeys: { disposableId: 'PBI009_DISPOSABLE_ID', testDatabaseUrl: 'PBI009_TEST_DATABASE_URL', allowDisposable: 'PBI009_ALLOW_DISPOSABLE' },
  });
}

/** PBI-011 Card database guard — backward-compatible wrapper. */
export function requireDisposableCardDatabase(env: NodeJS.ProcessEnv) {
  return requireDisposableDatabase(env, {
    prefix: 'card',
    envKeys: { disposableId: 'CARD_DISPOSABLE_ID', testDatabaseUrl: 'CARD_TEST_DATABASE_URL', allowDisposable: 'CARD_ALLOW_DISPOSABLE' },
  });
}
