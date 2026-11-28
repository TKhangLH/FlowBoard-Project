import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { requireIsolatedDatabase } from '../src/db/safety.js';
import { createPasswords } from '../src/password.js';
import { createTokens, digest } from '../src/tokens.js';
import { loginAttempts, users } from '../src/db/schema.js';
import { config, fixtureUser, origin } from './helpers.js';

// Explicit command only; absence of isolated DB fails, never silently skips.
describe('isolated PostgreSQL transactions and concurrency', () => {
  let admin: pg.Pool | undefined;
  let pool: pg.Pool;
  let app: FastifyInstance | undefined;
  let hash: string;
  const password = randomBytes(18).toString('base64');
  const schema = `flowboard_test_${randomUUID().replaceAll('-', '')}`;
  let schemaCreated = false;
  let user = fixtureUser(null);
  let time = new Date('2026-10-27T00:00:00Z');
  beforeAll(async () => {
    const connectionString = requireIsolatedDatabase(process.env, 'test');
    admin = new pg.Pool({ connectionString, connectionTimeoutMillis: 3000 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}`, max: 12, connectionTimeoutMillis: 3000 });
    await migrate(drizzle(pool), { migrationsFolder: './drizzle', migrationsSchema: schema });
    // Current Auth requires the real additive PBI-042 upgrade after historical migrations.
    await pool.query(await readFile(new URL('../drizzle/0008_password_reset.sql', import.meta.url), 'utf8'));
    const passwords = await createPasswords(config().argon2);
    hash = await passwords.hash(password);
    app = await buildApp({ config: config(), repo: createRepository(pool), passwords, now: () => time });
  });
  afterAll(async () => {
    await app?.close();
    if (pool) await pool.end();
    // Only the unique schema created by this suite, inside a guarded test DB.
    if (schemaCreated) await admin!.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin?.end();
  });
  beforeEach(async () => {
    time = new Date('2026-10-27T00:00:00Z');
    await pool.query('TRUNCATE refresh_tokens, users, login_attempts CASCADE');
    user = fixtureUser(hash);
    await drizzle(pool).insert(users).values(user);
  });
  const login = (pw = password, email = user.email) => app!.inject({ method: 'POST', url: '/api/auth/login',
    headers: origin, payload: { email, password: pw } });
  const cookie = (response: { cookies: { name: string; value: string }[] }) => `refresh_token=${response.cookies[0].value}`;
  const refresh = (value: string) => app!.inject({ method: 'POST', url: '/api/auth/refresh', headers: { ...origin, cookie: value } });

  it('migrates idempotently and database-enforces normalized email uniqueness', async () => {
    await migrate(drizzle(pool), { migrationsFolder: './drizzle', migrationsSchema: schema });
    const results = await Promise.allSettled([1, 2].map(() => drizzle(pool).insert(users).values({
      ...fixtureUser(hash), email: '  CONCURRENT@example.invalid  ',
    })));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const result = await pool.query("SELECT count(*)::int AS count FROM users WHERE lower(btrim(email)) = 'concurrent@example.invalid'");
    expect(result.rows[0].count).toBe(1);
  });
  it('cascades card and board children and preserves activity when its actor is deleted', async () => {
    const actorId = randomUUID();
    const workspaceId = randomUUID();
    const boardId = randomUUID();
    const listId = randomUUID();
    const cardId = randomUUID();
    const labelId = randomUUID();
    const checklistId = randomUUID();
    await pool.query('INSERT INTO users(id,full_name,email) VALUES ($1,$2,$3)',
      [actorId, 'Synthetic Actor', 'actor@example.invalid']);
    await pool.query('INSERT INTO workspaces(id,name,slug,owner_id) VALUES ($1,$2,$3,$4)',
      [workspaceId, 'Synthetic Workspace', `schema-${workspaceId}`, user.id]);
    await pool.query('INSERT INTO boards(id,workspace_id,name) VALUES ($1,$2,$3)',
      [boardId, workspaceId, 'Synthetic Board']);
    await pool.query('INSERT INTO lists(id,board_id,title) VALUES ($1,$2,$3)',
      [listId, boardId, 'Synthetic List']);
    await pool.query('INSERT INTO cards(id,list_id,title,position) VALUES ($1,$2,$3,$4)',
      [cardId, listId, 'Synthetic Card', 'a']);
    await pool.query('INSERT INTO labels(id,board_id,name,color) VALUES ($1,$2,$3,$4)',
      [labelId, boardId, 'Synthetic Label', 'blue']);
    await pool.query('INSERT INTO card_labels(card_id,label_id) VALUES ($1,$2)', [cardId, labelId]);
    await pool.query('INSERT INTO checklists(id,card_id,title) VALUES ($1,$2,$3)',
      [checklistId, cardId, 'Synthetic Checklist']);
    await pool.query('INSERT INTO checklist_items(checklist_id,content) VALUES ($1,$2)',
      [checklistId, 'Synthetic Item']);
    await pool.query(`INSERT INTO activity_logs(card_id,actor_user_id,action,description)
      VALUES ($1,$2,$3,$4)`, [cardId, actorId, 'created', 'Synthetic activity']);

    await pool.query('DELETE FROM users WHERE id=$1', [actorId]);
    expect((await pool.query('SELECT actor_user_id FROM activity_logs WHERE card_id=$1', [cardId])).rows)
      .toEqual([{ actor_user_id: null }]);

    await pool.query('DELETE FROM cards WHERE id=$1', [cardId]);
    const cardChildren = await Promise.all([
      pool.query('SELECT count(*)::int AS count FROM card_labels WHERE card_id=$1', [cardId]),
      pool.query('SELECT count(*)::int AS count FROM checklists WHERE card_id=$1', [cardId]),
      pool.query('SELECT count(*)::int AS count FROM checklist_items WHERE checklist_id=$1', [checklistId]),
      pool.query('SELECT count(*)::int AS count FROM activity_logs WHERE card_id=$1', [cardId]),
      pool.query('SELECT count(*)::int AS count FROM labels WHERE id=$1', [labelId]),
    ]);
    expect(cardChildren.map(result => result.rows[0].count)).toEqual([0, 0, 0, 0, 1]);

    await pool.query('DELETE FROM boards WHERE id=$1', [boardId]);
    expect((await pool.query('SELECT count(*)::int AS count FROM labels WHERE id=$1', [labelId])).rows[0].count).toBe(0);
  });
  it.each([false, true])('does not lose simultaneous failures for known/unknown email: unknown=%s', async unknown => {
    const email = unknown ? 'absent@example.invalid' : user.email;
    const results = await Promise.all(Array.from({ length: 6 }, () => login('incorrect', email)));
    expect(results.filter(r => r.statusCode === 401)).toHaveLength(5);
    expect(results.filter(r => r.statusCode === 429)).toHaveLength(1);
    const result = await pool.query('SELECT failed_login_count, locked_until FROM login_attempts WHERE identifier_hash=$1', [digest(email)]);
    expect(result.rows[0].failed_login_count).toBe(6);
    const expiry = result.rows[0].locked_until.getTime();
    expect((await login(password, email)).statusCode).toBe(429);
    expect((await pool.query('SELECT locked_until FROM login_attempts WHERE identifier_hash=$1', [digest(email)])).rows[0].locked_until.getTime()).toBe(expiry);
    time = new Date(time.getTime() + 900000);
    expect((await login(unknown ? 'incorrect' : password, email)).statusCode).toBe(unknown ? 401 : 200);
    if (!unknown) {
      const [row] = await drizzle(pool).select().from(users).where(eq(users.id, user.id));
      expect(row.failedLoginCount).toBe(0);
      expect(row.lockedUntil).toBeNull();
    }
  });
  it('serializes correct login racing the sixth failure without bypassing a lock', async () => {
    for (let i = 0; i < 5; i++) await login('incorrect');
    const results = await Promise.all([login('incorrect'), login()]);
    const row = (await pool.query('SELECT failed_login_count, locked_until FROM users WHERE id=$1', [user.id])).rows[0];
    if (results[0].statusCode === 429) {
      expect(results[1].statusCode).toBe(429);
      expect(row.failed_login_count).toBe(6);
      expect((await pool.query('SELECT count(*)::int AS count FROM refresh_tokens')).rows[0].count).toBe(0);
    } else {
      expect(results[0].statusCode).toBe(401);
      expect(results[1].statusCode).toBe(200);
      expect(row.failed_login_count).toBe(1);
      expect(row.locked_until).toBeNull();
    }
  });
  it('allows exactly one concurrent rotation and commits replay-family revocation', async () => {
    const first = cookie(await login());
    const results = await Promise.all([refresh(first), refresh(first)]);
    expect(results.map(r => r.statusCode).sort()).toEqual([200, 401]);
    const successful = results.find(r => r.statusCode === 200)!;
    expect((await refresh(cookie(successful))).statusCode).toBe(401);
    const rows = (await pool.query('SELECT used_at, revoked_at, token_hash FROM refresh_tokens')).rows;
    expect(rows).toHaveLength(2);
    expect(rows.every(r => r.revoked_at !== null)).toBe(true);
    expect(rows.every(r => !first.includes(r.token_hash))).toBe(true);
  });
  it('logout racing rotation leaves no usable descendant in the family', async () => {
    const first = cookie(await login());
    const [rotated, logout] = await Promise.all([refresh(first), app!.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...origin, cookie: first } })]);
    expect(logout.statusCode).toBe(200);
    expect([200, 401]).toContain(rotated.statusCode);
    if (rotated.statusCode === 200) expect((await refresh(cookie(rotated))).statusCode).toBe(401);
    expect((await pool.query('SELECT count(*)::int AS count FROM refresh_tokens WHERE revoked_at IS NULL')).rows[0].count).toBe(0);
  });
  it('cleanup respects batch size, retention boundary and active locks', async () => {
    const cutoff = new Date(time.getTime() - 604800000);
    const old = new Date(cutoff.getTime() - 1);
    await drizzle(pool).insert(loginAttempts).values([
      { identifierHash: 'stale-a', updatedAt: old },
      { identifierHash: 'stale-b', updatedAt: old, failedLoginCount: 6, lockedUntil: time },
      { identifierHash: 'active-lock', updatedAt: old, failedLoginCount: 6, lockedUntil: new Date(time.getTime() + 1000) },
      { identifierHash: 'boundary', updatedAt: cutoff },
    ]);
    const repo = createRepository(pool);
    expect(await repo.cleanupAttempts(cutoff, time, 1)).toBe(1);
    expect(await repo.cleanupAttempts(cutoff, time, 500)).toBe(1);
    expect((await pool.query('SELECT identifier_hash FROM login_attempts ORDER BY identifier_hash')).rows
      .map(row => row.identifier_hash)).toEqual(['active-lock', 'boundary']);
  });
  it('cleanup skips a row locked by an in-flight login and preserves user failures', async () => {
    const cutoff = new Date(time.getTime() - 604800000);
    await drizzle(pool).insert(loginAttempts).values({ identifierHash: digest(user.email),
      updatedAt: new Date(cutoff.getTime() - 1), failedLoginCount: 5 });
    await drizzle(pool).update(users).set({ failedLoginCount: 5 }).where(eq(users.id, user.id));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT * FROM login_attempts WHERE identifier_hash=$1 FOR UPDATE', [digest(user.email)]);
      expect(await createRepository(pool).cleanupAttempts(cutoff, time, 500)).toBe(0);
    } finally { await client.query('ROLLBACK'); client.release(); }
    expect(await createRepository(pool).cleanupAttempts(cutoff, time, 500)).toBe(1);
    expect((await login('incorrect')).statusCode).toBe(429);
    expect((await pool.query('SELECT failed_login_count FROM users WHERE id=$1', [user.id])).rows[0].failed_login_count).toBe(6);
  });
  it('cleanup racing the login upsert does not lose the row or bypass account failures', async () => {
    const cutoff = new Date(time.getTime() - 604800000);
    await drizzle(pool).insert(loginAttempts).values({ identifierHash: digest(user.email),
      updatedAt: new Date(cutoff.getTime() - 1), failedLoginCount: 5 });
    await drizzle(pool).update(users).set({ failedLoginCount: 5 }).where(eq(users.id, user.id));
    const [, response] = await Promise.all([createRepository(pool).cleanupAttempts(cutoff, time, 500), login('incorrect')]);
    expect(response.statusCode).toBe(429);
    const rows = (await pool.query('SELECT failed_login_count FROM login_attempts WHERE identifier_hash=$1', [digest(user.email)])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].failed_login_count).toBe(6);
  });
  async function withInsertFailure(work: () => Promise<void>) {
    await pool.query("CREATE FUNCTION reject_test_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic insert failure'; END $$");
    await pool.query('CREATE TRIGGER reject_test_insert BEFORE INSERT ON refresh_tokens FOR EACH ROW EXECUTE FUNCTION reject_test_insert()');
    try { await work(); } finally {
      await pool.query('DROP TRIGGER reject_test_insert ON refresh_tokens');
      await pool.query('DROP FUNCTION reject_test_insert()');
    }
  }
  it('rolls back login state and issues no session if inserting refresh fails', async () => {
    await login('incorrect');
    await withInsertFailure(async () => {
      const response = await login();
      expect(response.statusCode).toBe(503);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(response.json().data).toBeUndefined();
      const row = (await pool.query('SELECT failed_login_count FROM users WHERE id=$1', [user.id])).rows[0];
      expect(row.failed_login_count).toBe(1);
      expect((await pool.query('SELECT count(*)::int AS count FROM refresh_tokens')).rows[0].count).toBe(0);
    });
  });
  it('rolls back consuming old token when inserting successor fails, so retry can succeed', async () => {
    const first = cookie(await login());
    await withInsertFailure(async () => {
      const response = await refresh(first);
      expect(response.statusCode).toBe(503);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(response.json().data).toBeUndefined();
      expect((await pool.query('SELECT used_at FROM refresh_tokens')).rows[0].used_at).toBeNull();
    });
    expect((await refresh(first)).statusCode).toBe(200);
  });
});

it('applies the Google migration and gives concurrent first logins the same user', async () => {
  const connectionString = requireIsolatedDatabase(process.env, 'test');
  const schema = `flowboard_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Pool({ connectionString, connectionTimeoutMillis: 3000 });
  const pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}`, connectionTimeoutMillis: 3000 });
  let schemaCreated = false;
  let googleApp: FastifyInstance | undefined;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    for (const file of [
      '0000_lush_nick_fury.sql',
      '0008_password_reset.sql',
      '0010_user_profile_avatar.sql',
      '0023_google_identities.sql',
    ]) {
      await pool.query(await readFile(new URL(`../drizzle/${file}`, import.meta.url), 'utf8'));
    }
    const legacyUser = { ...fixtureUser('synthetic-hash'), email: '  Legacy@example.invalid  ' };
    await drizzle(pool).insert(users).values(legacyUser);
    await pool.query('INSERT INTO google_identities (subject, user_id) VALUES ($1, $2)', ['synthetic-legacy-subject', legacyUser.id]);
    const upgrade = await readFile(new URL('../drizzle/0024_google_identity_email.sql', import.meta.url), 'utf8');
    await pool.query(upgrade);
    await pool.query(upgrade);
    expect((await pool.query('SELECT email FROM google_identities WHERE user_id=$1', [legacyUser.id])).rows)
      .toEqual([{ email: 'legacy@example.invalid' }]);
    const googleConfig = { ...config(), googleClientId: 'synthetic-client.apps.googleusercontent.com' };
    googleApp = await buildApp({
      config: googleConfig,
      repo: createRepository(pool),
      googleVerifier: async () => ({
        sub: 'synthetic-parallel-subject',
        email: 'member@example.invalid',
        email_verified: true,
        hd: 'example.invalid',
      }),
    });
    const responses = await Promise.all(Array.from({ length: 5 }, () => googleApp!.inject({
      method: 'POST', url: '/api/auth/google', headers: origin, payload: { credential: 'synthetic' },
    })));
    expect(responses.map(response => response.statusCode)).toEqual([200, 200, 200, 200, 200]);
    const ids = responses.map(response => response.json().data.user.id);
    expect(new Set(ids).size).toBe(1);
    expect((await pool.query('SELECT user_id, email FROM google_identities WHERE subject=$1', ['synthetic-parallel-subject'])).rows)
      .toEqual([{ user_id: ids[0], email: 'member@example.invalid' }]);

    const session = await createTokens(googleConfig, () => new Date()).issue(legacyUser.id, undefined, legacyUser.authVersion);
    const headers = { ...origin, authorization: `Bearer ${session.accessToken}` };
    const status = await googleApp.inject({ url: '/api/auth/google/link', headers });
    expect(status.json().data).toEqual({ linked: true, email: 'legacy@example.invalid', canUnlink: true });
    const unlink = await googleApp.inject({ method: 'DELETE', url: '/api/auth/google/link', headers });
    expect(unlink.json().data).toEqual({ linked: false });
    expect((await pool.query('SELECT email FROM google_identities WHERE user_id=$1', [legacyUser.id])).rowCount).toBe(0);
  } finally {
    await googleApp?.close();
    await pool.end();
    if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
