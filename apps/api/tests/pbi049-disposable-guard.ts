import { requireDisposableDatabase } from './disposable-db-guard.js';

export const requirePbi049Database = (env: NodeJS.ProcessEnv) => requireDisposableDatabase(env, {
  prefix: 'pbi049', envKeys: { disposableId: 'PBI049_DISPOSABLE_ID',
    testDatabaseUrl: 'PBI049_TEST_DATABASE_URL', allowDisposable: 'PBI049_ALLOW_DISPOSABLE' },
});

