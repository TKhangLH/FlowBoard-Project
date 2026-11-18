import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import argon2 from 'argon2';
import { afterEach, expect, it, vi } from 'vitest';
import { createSharedTestUser } from '../scripts/lib/shared-test-user.js';
import { isolatedFixture } from './reconciliation-fixtures.js';
import { reconcileDatabase } from '../src/db/reconcile.js';

let fixture: Awaited<ReturnType<typeof isolatedFixture>> | undefined;
afterEach(async () => { await fixture?.close(); fixture = undefined; });

async function setup() {
  fixture = await isolatedFixture(); // Guards loopback, explicit opt-in and test DB name.
  const admin = fixture.pool;
  await reconcileDatabase(admin);
  // Current application schema includes the additive Auth version upgrade.
  await admin.query(await readFile(new URL('../drizzle/0008_password_reset.sql', import.meta.url), 'utf8'));
  const applicationName = `shared_user_fixture_${randomUUID()}`;
  const pools: pg.Pool[] = [];
  const ends: ReturnType<typeof vi.spyOn>[] = [];
  const env = {
    DATABASE_URL: admin.options.connectionString!, FLOWBOARD_TEST_USER_ALLOW_SHARED_DB: 'true',
    FLOWBOARD_TEST_USER_EMAIL: ' Synthetic@Example.invalid ', FLOWBOARD_TEST_USER_NAME: 'Synthetic Local User',
    FLOWBOARD_TEST_USER_PASSWORD: `Aa1!${randomBytes(24).toString('hex')}`,
  };
  const makePool = (connectionString: string) => {
    const pool = new pg.Pool({ connectionString, application_name: applicationName,
      max: 1, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
    pools.push(pool); ends.push(vi.spyOn(pool, 'end'));
    return pool;
  };
  const assertClosed = async () => {
    expect(pools.length).toBeGreaterThan(0);
    for (const end of ends) expect(end).toHaveBeenCalledTimes(1);
    for (const pool of pools) expect(pool.totalCount).toBe(0);
    // pg_stat_activity can lag socket closure very briefly.
    await expect.poll(async () => Number((await admin.query(
      'SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1',
      [applicationName])).rows[0].count), { timeout: 2000 }).toBe(0);
  };
  return { admin, env, makePool, assertClosed };
}

it('creates one normalized unverified user with a real verifiable Argon2id hash', async () => {
  const f = await setup();
  expect(await createSharedTestUser(f.env, f)).toEqual({ ok: true, code: 'CREATED' });
  const rows = (await f.admin.query('SELECT * FROM public.users')).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0].email).toBe('synthetic@example.invalid');
  expect(rows[0].email_verified_at).toBeNull();
  expect(rows[0].password_hash.startsWith('$argon2id$')).toBe(true);
  expect(await argon2.verify(rows[0].password_hash, f.env.FLOWBOARD_TEST_USER_PASSWORD)).toBe(true);
  expect((await f.admin.query('SELECT count(*)::int AS count FROM public.workspaces')).rows[0].count).toBe(0);
  expect((await f.admin.query('SELECT count(*)::int AS count FROM public.workspace_members')).rows[0].count).toBe(0);
  await f.assertClosed();
});

it('refuses a normalized duplicate without overwriting any existing user field', async () => {
  const f = await setup();
  expect(await createSharedTestUser(f.env, f)).toEqual({ ok: true, code: 'CREATED' });
  await f.admin.query("UPDATE public.users SET email=' SYNTHETIC@example.invalid '");
  const before = (await f.admin.query('SELECT * FROM public.users')).rows;
  expect(await createSharedTestUser({ ...f.env, FLOWBOARD_TEST_USER_NAME: 'Different Synthetic Name',
    FLOWBOARD_TEST_USER_PASSWORD: `Bb2!${randomBytes(24).toString('hex')}` }, f))
    .toEqual({ ok: false, code: 'EMAIL_EXISTS' });
  expect((await f.admin.query('SELECT * FROM public.users')).rows).toEqual(before);
  await f.assertClosed();
});

it('allows only one of two simultaneous requests for the same normalized email', async () => {
  const f = await setup();
  const results = await Promise.all([
    createSharedTestUser(f.env, f),
    createSharedTestUser({ ...f.env, FLOWBOARD_TEST_USER_EMAIL: 'synthetic@example.invalid' }, f),
  ]);
  expect(results.filter(r => r.ok)).toHaveLength(1);
  expect(results.find(r => !r.ok)).toEqual({ ok: false, code: 'EMAIL_EXISTS' });
  expect((await f.admin.query('SELECT count(*)::int AS count FROM public.users')).rows[0].count).toBe(1);
  await f.assertClosed();
});

it('rolls back a real AFTER INSERT failure and closes the connection', async () => {
  const f = await setup();
  await f.admin.query(`CREATE FUNCTION public.synthetic_reject_user() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'synthetic failure' USING ERRCODE='23514'; END $$;
    CREATE TRIGGER synthetic_reject_user AFTER INSERT ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.synthetic_reject_user()`);
  expect(await createSharedTestUser(f.env, f)).toEqual({ ok: false, code: '23514' });
  expect((await f.admin.query('SELECT count(*)::int AS count FROM public.users')).rows[0].count).toBe(0);
  await f.assertClosed();
});

it('returns a safe lock-timeout code, rolls back and closes while another writer holds the lock', async () => {
  const f = await setup();
  const blocker = await f.admin.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE public.users IN ROW EXCLUSIVE MODE');
    expect(await createSharedTestUser(f.env, f)).toEqual({ ok: false, code: '55P03' });
    expect((await f.admin.query('SELECT count(*)::int AS count FROM public.users')).rows[0].count).toBe(0);
    await f.assertClosed();
  } finally { await blocker.query('ROLLBACK'); blocker.release(); }
});
