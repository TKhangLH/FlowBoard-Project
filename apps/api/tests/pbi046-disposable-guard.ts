import { requireDisposableDatabase } from './disposable-db-guard.js';
export const requirePbi046Database = (env: NodeJS.ProcessEnv) => requireDisposableDatabase(env, {
  prefix: 'pbi046', envKeys: { disposableId: 'PBI046_DISPOSABLE_ID', testDatabaseUrl: 'PBI046_TEST_DATABASE_URL', allowDisposable: 'PBI046_ALLOW_DISPOSABLE' },
});
