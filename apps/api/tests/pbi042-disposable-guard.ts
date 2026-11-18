import { requireDisposableDatabase } from './disposable-db-guard.js';
export const requirePbi042Database = (env: NodeJS.ProcessEnv) => requireDisposableDatabase(env, {
  prefix: 'pbi042', envKeys: { disposableId: 'PBI042_DISPOSABLE_ID',
    testDatabaseUrl: 'PBI042_TEST_DATABASE_URL', allowDisposable: 'PBI042_ALLOW_DISPOSABLE' },
});
