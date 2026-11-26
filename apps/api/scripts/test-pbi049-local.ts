import { runDisposablePostgres } from './lib/disposable-postgres.js';

await runDisposablePostgres('pbi049', 'tests/comment-mention.postgres.test.ts', 'tests/comments.postgres.test.ts');

