import { randomUUID } from 'node:crypto';
import { URL } from 'node:url';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { createPasswords } from '../../src/password.js';
import { users } from '../../src/db/schema.js';
import { safeFailure } from '../../src/diagnostics.js';

const inputSchema = z.object({
  // Same email normalization/validation as the login endpoint.
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  name: z.string().trim().min(1).max(200),
  password: z.string().min(8).max(1024).regex(/[A-Z]/).regex(/[a-z]/).regex(/\d/).regex(/[^\w\s]/),
});
type Result = { ok: boolean; code: string };
type Dependencies = { makePool?: (connectionString: string) => pg.Pool };

// No dotenv, API startup, cleanup, migration or CLI arguments.
export async function createSharedTestUser(env: NodeJS.ProcessEnv, dependencies: Dependencies = {}): Promise<Result> {
  if (env.FLOWBOARD_TEST_USER_ALLOW_SHARED_DB !== 'true') return { ok: false, code: 'OPT_IN_REQUIRED' };
  let connectionString: string;
  try {
    if (!env.DATABASE_URL) return { ok: false, code: 'DATABASE_URL_REQUIRED' };
    const url = new URL(env.DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) throw new Error();
    connectionString = env.DATABASE_URL;
  } catch { return { ok: false, code: 'INVALID_DATABASE_URL' }; }
  const parsed = inputSchema.safeParse({ email: env.FLOWBOARD_TEST_USER_EMAIL,
    name: env.FLOWBOARD_TEST_USER_NAME, password: env.FLOWBOARD_TEST_USER_PASSWORD });
  if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };

  let pool: pg.Pool | undefined;
  let client: pg.PoolClient | undefined;
  let transaction = false;
  let broken = false;
  let result: Result = { ok: false, code: 'UNKNOWN' };
  const failed = (error: unknown) => { result = { ok: false, code: safeFailure(error).code }; };
  const onError = (error: unknown) => { broken = true; failed(error); };
  try {
    // Existing Argon2id implementation and the application's default cost settings.
    const passwords = await createPasswords({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const passwordHash = await passwords.hash(parsed.data.password);
    pool = (dependencies.makePool ?? (url => new pg.Pool({ connectionString: url,
      max: 1, connectionTimeoutMillis: 5000, statement_timeout: 10000 })))(connectionString);
    pool.on('error', onError);
    client = await pool.connect();
    client.on('error', onError);
    if (broken) throw new Error();
    await client.query('BEGIN');
    transaction = true;
    await client.query('SET LOCAL search_path = public, pg_catalog');
    await client.query("SET LOCAL lock_timeout = '5s'");
    // Serialize the check/insert with other writers even if a normalized unique index is missing.
    // Hashing is already finished, so the write lock is held only for the DB operations.
    await client.query('LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE');
    const db = drizzle(client);
    const existing = await db.select({ id: users.id }).from(users)
      .where(sql`lower(btrim(${users.email})) = ${parsed.data.email}`).limit(1);
    if (existing.length) {
      result = { ok: false, code: 'EMAIL_EXISTS' };
    } else {
      if (broken) throw new Error();
      await db.insert(users).values({ id: randomUUID(), email: parsed.data.email,
        fullName: parsed.data.name, passwordHash, emailVerifiedAt: null });
      if (broken) throw new Error();
      await client.query('COMMIT');
      transaction = false;
      if (!broken) result = { ok: true, code: 'CREATED' };
    }
  } catch (error) { failed(error); }
  finally {
    if (client) {
      if (transaction && !broken) {
        try { await client.query('ROLLBACK'); } catch (error) { broken = true; failed(error); }
      }
      try { client.release(broken || !result.ok); } catch (error) { failed(error); }
    }
    if (pool) { try { await pool.end(); } catch (error) { failed(error); } }
  }
  return result;
}
