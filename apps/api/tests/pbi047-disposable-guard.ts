import { requireDisposableDatabase } from './disposable-db-guard.js';

export const requirePbi047Database = (env: NodeJS.ProcessEnv) => requireDisposableDatabase(env, {
  prefix: 'pbi047', envKeys: { disposableId: 'PBI047_DISPOSABLE_ID',
    testDatabaseUrl: 'PBI047_TEST_DATABASE_URL', allowDisposable: 'PBI047_ALLOW_DISPOSABLE' },
});

