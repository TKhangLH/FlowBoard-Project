import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { requireIsolatedDatabase } from '../src/db/safety.js';
import { safeFailure } from '../src/diagnostics.js';
import { createPasswords } from '../src/password.js';
import { createRepository } from '../src/db/repository.js';
import { inspectDatabase } from '../src/db/inspect.js';
import { buildApp } from '../src/app.js';
import { config, origin } from './helpers.js';

// Explicit command only. Uses the literal public schema targeted by the SQL files.
// Refuses a nonempty DB; drops ONLY objects created by this suite, never public/auth schemas.
describe('additive SQL upgrade on an explicitly disposable local database', () => {
  let pool: pg.Pool | undefined;
  let client: pg.PoolClient | undefined;
  let app: FastifyInstance | undefined;
  let ownsUsers = false;
  let ownsCollision = false;
  let ownsResetTables = false;
  let asyncFailure: Error | undefined;
  let passwordHash: string;
  const password = randomBytes(24).toString('base64');
  const sql: string[] = [];
  const sanitized = (error: unknown) => {
    // SQL guard RAISE and intentional name collision are expected only in this suite.
    const sqlState = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    const code = sqlState === 'P0001' || sqlState === '42P07' ? sqlState : safeFailure(error).code;
    return Object.assign(new Error('Local SQL upgrade verification failed (details withheld)'), { code });
  };
  const recordError = (error: unknown) => { asyncFailure = sanitized(error); };
  const query = async (text: string, values?: unknown[]) => {
    if (asyncFailure) throw asyncFailure;
    try { return await client!.query(text, values); }
    catch (error) { throw sanitized(error); }
  };
  const phase = async (index: number) => {
    try { return await query(sql[index]); }
    catch (error) {
      // Multi-statement failure leaves the explicit transaction aborted.
      // The original error is already sanitized; always restore the connection.
      try { await query('ROLLBACK'); } catch { /* pool teardown still follows */ }
      throw error;
    }
  };
  const snapshot = async () => (await query(`SELECT id, full_name, email, password_hash,
    email_verified_at, created_at, updated_at FROM public.users ORDER BY id`)).rows;
  const metadata = async () => (await query(`SELECT a.attname, a.atttypid, a.atttypmod,
    a.attnotnull, pg_get_expr(d.adbin,d.adrelid) AS default_expression
    FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d
    ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attrelid='public.users'::regclass AND a.attnum BETWEEN 1 AND 7 ORDER BY a.attnum`)).rows;
  beforeAll(async () => {
    // Never inspect or fall back to process.env.DATABASE_URL.
    const connectionString = requireIsolatedDatabase(process.env, 'test');
    if (process.env.AUTH_SQL_UPGRADE_ALLOW_PUBLIC_SCHEMA !== 'true') {
      throw new Error('Explicit disposable-public-schema opt-in required (values withheld)');
    }
    pool = new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 3000,
      statement_timeout: 15000, options: '-c search_path=public' });
    pool.on('error', recordError);
    try {
      client = await pool.connect();
      client.on('error', recordError);
      const occupied = await query(`SELECT 1 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'
          AND c.relkind IN ('r','p','v','m','f','S') LIMIT 1`);
      if (occupied.rowCount) throw new Error('Refusing nonempty database; create a new dedicated test database');
      const lock = await query('SELECT pg_try_advisory_lock(192837465, 20261028) AS acquired');
      if (!lock.rows[0].acquired) throw new Error('Another SQL upgrade suite holds the local test lock');
      for (const name of ['00_preflight', '01_add_auth_tables', '02_add_users_constraints', '03_validate_users_constraints']) {
        sql.push(await readFile(new URL(`../sql/supabase-auth/${name}.sql`, import.meta.url), 'utf8'));
      }
      const passwords = await createPasswords(config().argon2);
      passwordHash = await passwords.hash(password);
    } catch (error) { throw sanitized(error); }
  });
  beforeEach(async () => {
    await query(`CREATE TABLE public.users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name varchar(255) NOT NULL, email varchar(255) NOT NULL,
      password_hash varchar(255), email_verified_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT users_email_unique UNIQUE(email))`);
    ownsUsers = true;
    await query(`INSERT INTO public.users (full_name,email,password_hash)
      VALUES ('Synthetic Existing','existing@example.invalid',$1),
      ('Synthetic Preserved','preserved@example.invalid',NULL)`, [passwordHash]);
  });
  afterEach(async () => {
    try { await app?.close(); } finally { app = undefined; }
    if (!client) return;
    // All names below are owned by this run, behind the empty-DB and opt-in guards.
    try { await query('ROLLBACK'); } catch { /* broken connections are destroyed below */ }
    if (ownsUsers) {
      if (ownsResetTables) {
        await query('DROP TABLE public.password_reset_tokens');
        await query('DROP TABLE public.password_reset_limits');
        ownsResetTables = false;
      }
      await query('DROP TABLE IF EXISTS public.refresh_tokens');
      await query('DROP TABLE IF EXISTS public.login_attempts');
      await query('DROP TABLE public.users');
      ownsUsers = false;
    }
    if (ownsCollision) { await query('DROP TABLE public.refresh_expiry_idx'); ownsCollision = false; }
  });
  afterAll(async () => {
    try { client?.release(true); } finally { await pool?.end(); }
  });

  it('preserves old rows/types/defaults and exercises real HTTP login/refresh/logout', async () => {
    const beforeRows = await snapshot(); const beforeMetadata = await metadata();
    for (let i = 0; i < 4; i++) await phase(i);
    expect(await snapshot()).toEqual(beforeRows);
    expect(await metadata()).toEqual(beforeMetadata);
    const report = await inspectDatabase({ query });
    // varchar/default differences on users are reviewed compatibility decisions.
    expect(report.problems.filter(p => !p.startsWith('users.'))).toEqual([]);
    for (const table of report.tables.filter(t => t.name !== 'users')) {
      expect(table.rls).toBe(true); expect(table.rls_active).toBe(false); // owner connection
    }
    const initial = await query('SELECT failed_login_count, locked_until FROM public.users');
    expect(initial.rows.every(r => r.failed_login_count === 0 && r.locked_until === null)).toBe(true);
    expect((await query(`SELECT count(*)::int AS count FROM pg_catalog.pg_constraint
      WHERE conrelid='public.users'::regclass AND conname='users_email_unique'`)).rows[0].count).toBe(1);
    await query(await readFile(new URL('../drizzle/0008_password_reset.sql', import.meta.url), 'utf8'));
    ownsResetTables = true;
    app = await buildApp({ config: config(), repo: createRepository(pool!) });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const post = (path: string, cookie?: string, body?: object) => fetch(`${address}/api/auth/${path}`, {
      method: 'POST', headers: { ...origin,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const login = await post('login', undefined, { email: 'existing@example.invalid', password });
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie')?.split(';')[0]; expect(!!cookie).toBe(true);
    const refresh = await post('refresh', cookie); expect(refresh.status).toBe(200);
    const rotated = refresh.headers.get('set-cookie')?.split(';')[0]; expect(!!rotated).toBe(true);
    expect((await post('logout', rotated)).status).toBe(204);
    expect((await post('refresh', rotated)).status).toBe(401);
  });
  it('reports normalized duplicates, stops phase 02 atomically and preserves rows and phase 01', async () => {
    await query(`INSERT INTO public.users(full_name,email) VALUES
      ('Synthetic Duplicate A','Dupe@example.invalid'), ('Synthetic Duplicate B',' dupe@example.invalid ')`);
    const before = await snapshot();
    const preflight = await phase(0);
    const results = preflight as unknown as pg.QueryResult[];
    expect(results.some(r => r.rows?.some(row => row.duplicate_normalized_email_groups === '1'))).toBe(true);
    await phase(1);
    await expect(phase(2)).rejects.toMatchObject({ code: 'P0001' });
    expect(await snapshot()).toEqual(before);
    expect((await query("SELECT to_regclass('public.users_normalized_email_unique') AS idx")).rows[0].idx).toBeNull();
    expect((await query(`SELECT count(*)::int AS count FROM pg_catalog.pg_constraint
      WHERE conrelid='public.users'::regclass AND conname='users_name_not_empty'`)).rows[0].count).toBe(0);
    expect((await query("SELECT to_regclass('public.login_attempts') IS NOT NULL AS present")).rows[0].present).toBe(true);
  });
  it('blocks blank names without modifying synthetic rows', async () => {
    await query("INSERT INTO public.users(full_name,email) VALUES ('  ','blank@example.invalid')");
    const before = await snapshot(); await phase(1);
    await expect(phase(2)).rejects.toMatchObject({ code: 'P0001' });
    expect(await snapshot()).toEqual(before);
  });
  it('rejects rerunning phases 01/02; phase 03 validation can be repeated', async () => {
    await phase(1); await expect(phase(1)).rejects.toMatchObject({ code: 'P0001' });
    await phase(2); await expect(phase(2)).rejects.toMatchObject({ code: 'P0001' });
    await phase(3); await phase(3);
  });
  it('rolls back all of phase 01 when a later index creation fails', async () => {
    await query('CREATE TABLE public.refresh_expiry_idx (fixture integer)'); ownsCollision = true;
    const before = await snapshot();
    await expect(phase(1)).rejects.toMatchObject({ code: '42P07' });
    expect(await snapshot()).toEqual(before);
    expect((await query("SELECT to_regclass('public.refresh_tokens') AS relation")).rows[0].relation).toBeNull();
    expect((await query(`SELECT count(*)::int AS count FROM pg_catalog.pg_attribute
      WHERE attrelid='public.users'::regclass AND attname='failed_login_count' AND NOT attisdropped`)).rows[0].count).toBe(0);
  });
  it('stops instead of silently accepting a preexisting counter default', async () => {
    await query('ALTER TABLE public.users ADD COLUMN failed_login_count integer NOT NULL DEFAULT 5');
    await expect(phase(1)).rejects.toMatchObject({ code: 'P0001' });
    expect((await query('SELECT failed_login_count FROM public.users')).rows.every(r => r.failed_login_count === 5)).toBe(true);
  });
  it('refuses to validate a different CHECK with the expected name', async () => {
    await phase(1); await phase(2);
    await query(`ALTER TABLE public.users DROP CONSTRAINT users_failed_count_positive,
      ADD CONSTRAINT users_failed_count_positive CHECK (failed_login_count < 100) NOT VALID`);
    await expect(phase(3)).rejects.toMatchObject({ code: 'P0001' });
    expect((await query(`SELECT convalidated FROM pg_catalog.pg_constraint
      WHERE conrelid='public.users'::regclass AND conname='users_failed_count_positive'`)).rows[0].convalidated).toBe(false);
  });
});
