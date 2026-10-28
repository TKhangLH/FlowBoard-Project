import pg from 'pg';
import { BaselineError, reconcileDatabase } from '../src/db/reconcile.js';
import { requireIsolatedDatabase } from '../src/db/safety.js';

async function run() {
  const purpose = process.env.NODE_ENV === 'test' ? 'test' : 'local';
  const pool = new pg.Pool({ connectionString: requireIsolatedDatabase(process.env, purpose), connectionTimeoutMillis: 5000 });
  try {
    const result = await reconcileDatabase(pool);
    console.log(`Database baseline: ${result.baseline}; ${result.changed ? 'reconciled' : 'already reconciled'}.`);
  }
  finally { await pool.end(); }
}
run().catch(error => {
  console.error(error instanceof BaselineError ? error.message
    : 'Database reconciliation failed; see docs/migration-reconciliation.md (details withheld).'); process.exitCode = 1;
});
