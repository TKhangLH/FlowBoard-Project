import { requireDisposableDatabase } from './disposable-db-guard.js';

// Dedicated namespace: cannot reuse a PBI-011/PBI-027 database by accident.
export function requirePbi030Database(env: NodeJS.ProcessEnv) {
  return requireDisposableDatabase(env, {
    prefix: 'pbi030',
    envKeys: {
      disposableId: 'PBI030_DISPOSABLE_ID',
      testDatabaseUrl: 'PBI030_TEST_DATABASE_URL',
      allowDisposable: 'PBI030_ALLOW_DISPOSABLE',
    },
  });
}
