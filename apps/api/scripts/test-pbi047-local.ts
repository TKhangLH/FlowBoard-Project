import { runDisposablePostgres } from './lib/disposable-postgres.js';

await runDisposablePostgres('pbi047', 'tests/search.postgres.test.ts');
