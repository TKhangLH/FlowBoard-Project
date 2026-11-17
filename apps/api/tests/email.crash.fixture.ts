import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createEmailQueue } from '../src/email/queue.js';
import { emailConfig } from './email.fixture.js';
import { requirePbi041Database } from './pbi041-disposable-guard.js';

// Disposable consumer only: claim and wait to be killed, before any SMTP operation.
const guarded = requirePbi041Database(process.env);
const pool = new pg.Pool({ connectionString: guarded.connectionString, connectionTimeoutMillis: 3000 });
try {
  const identity = (await pool.query("SELECT current_setting('cluster_name') AS cluster")).rows[0];
  if (identity.cluster !== `flowboard_pbi041_${guarded.runId}`) throw new Error('Wrong disposable cluster');
  const job = await createEmailQueue(pool, emailConfig()).claim(randomUUID(), 90000);
  if (!job || !process.send) throw new Error('Disposable claim failed');
  process.send({ event: 'claimed', id: job.id });
  setInterval(() => {}, 1000);
} catch {
  await pool.end();
  console.error('Disposable consumer failed (details withheld)');
  process.exitCode = 1;
}
