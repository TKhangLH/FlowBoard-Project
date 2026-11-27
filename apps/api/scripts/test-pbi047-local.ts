import { runDisposablePostgres } from './lib/disposable-postgres.js';

await runDisposablePostgres('pbi047', process.argv.includes('--browser')
  ? 'tests/search.browser.test.mts' : 'tests/search.postgres.test.ts', undefined,
process.argv.includes('--browser') ? 360000 : 120000);
