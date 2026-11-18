import { requireDisposableDatabase } from './disposable-db-guard.js';

export const requirePbi045Database = (env: NodeJS.ProcessEnv) => requireDisposableDatabase(env, {
  prefix: 'pbi045', envKeys: { disposableId: 'PBI045_DISPOSABLE_ID',
    testDatabaseUrl: 'PBI045_TEST_DATABASE_URL', allowDisposable: 'PBI045_ALLOW_DISPOSABLE' },
});
