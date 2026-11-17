import { requireDisposableDatabase } from './disposable-db-guard.js';

export const requirePbi041Database = (env: NodeJS.ProcessEnv) => requireDisposableDatabase(env, {
  prefix: 'pbi041', envKeys: { disposableId: 'PBI041_DISPOSABLE_ID',
    testDatabaseUrl: 'PBI041_TEST_DATABASE_URL', allowDisposable: 'PBI041_ALLOW_DISPOSABLE' },
});
