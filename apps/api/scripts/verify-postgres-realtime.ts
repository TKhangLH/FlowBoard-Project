import { runDisposablePostgres } from './lib/disposable-postgres.js';

await runDisposablePostgres('pbi099', 'tests/postgres-realtime.test.ts');
