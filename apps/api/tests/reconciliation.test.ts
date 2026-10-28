import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import pg from 'pg';
import { BaselineError, reconcileDatabase } from '../src/db/reconcile.js';
import { baselineShape } from '../src/db/baseline.js';
import { isolatedFixture, applyHistory } from './reconciliation-fixtures.js';

let fixture: Awaited<ReturnType<typeof isolatedFixture>> | undefined;
afterEach(async () => { await fixture?.close(); fixture = undefined; });
const setup = async () => (fixture = await isolatedFixture()).pool;
const userId = randomUUID();
const workspaceId = randomUUID();
const memberId = randomUUID();

async function seed(pool: NonNullable<typeof fixture>['pool'], workspace: boolean) {
  await pool.query(`INSERT INTO users(id,full_name,email,password_hash,email_verified_at,created_at,updated_at)
    VALUES ($1,'Synthetic Migration User','migration@example.invalid',NULL,NULL,'2026-01-01Z','2026-01-02Z')`, [userId]);
  if (workspace) {
    await pool.query(`INSERT INTO workspaces(id,name,slug,description,owner_id,created_at,updated_at)
      VALUES ($1,'Synthetic Workspace','synthetic-workspace','Preserve me',$2,'2026-01-03Z','2026-01-04Z')`, [workspaceId, userId]);
    await pool.query(`INSERT INTO workspace_members(id,workspace_id,user_id,role,joined_at)
      VALUES ($1,$2,$3,'OWNER','2026-01-05Z')`, [memberId, workspaceId, userId]);
  }
}
async function userRows(pool: NonNullable<typeof fixture>['pool']) {
  return (await pool.query(`SELECT id,full_name,email,password_hash,email_verified_at,created_at,updated_at FROM users ORDER BY id`)).rows;
}
async function ledger(pool: NonNullable<typeof fixture>['pool']) {
  return (await pool.query('SELECT * FROM drizzle.__drizzle_migrations ORDER BY id')).rows;
}
async function shape(pool: NonNullable<typeof fixture>['pool']) {
  const client = await pool.connect();
  try { await client.query('SET search_path=public,pg_catalog'); return await baselineShape(client); }
  finally { client.release(); }
}

it.each(['empty', 'auth', 'workspace'] as const)('reconciles %s, preserves data/history, and safely repeats', async baseline => {
  const pool = await setup();
  if (baseline !== 'empty') {
    await applyHistory(pool, baseline);
    await seed(pool, baseline === 'workspace');
  }
  const beforeUsers = baseline === 'empty' ? [] : await userRows(pool);
  const beforeHistory = baseline === 'empty' ? [] : await ledger(pool);
  const beforeWorkspaces = baseline === 'workspace' ? (await pool.query('SELECT * FROM workspaces')).rows : [];
  const beforeMembers = baseline === 'workspace' ? (await pool.query('SELECT * FROM workspace_members')).rows : [];
  if (baseline === 'auth') {
    await pool.query(`UPDATE users SET failed_login_count=3,locked_until='2026-02-01Z'`);
    await pool.query(`INSERT INTO login_attempts VALUES ('synthetic-identifier',3,'2026-02-01Z','2026-01-06Z')`);
    await pool.query(`INSERT INTO refresh_tokens(id,user_id,family_id,token_hash,created_at,expires_at)
      VALUES ($1,$2,$3,'synthetic-token-digest','2026-01-01Z','2026-02-01Z')`, [randomUUID(), userId, randomUUID()]);
  }
  const authBefore = baseline === 'auth' ? {
    users: (await pool.query('SELECT * FROM users')).rows,
    attempts: (await pool.query('SELECT * FROM login_attempts')).rows,
    refresh: (await pool.query('SELECT * FROM refresh_tokens')).rows,
  } : undefined;
  expect(await reconcileDatabase(pool)).toEqual({ baseline, changed: true });
  expect(await userRows(pool)).toEqual(beforeUsers);
  if (baseline !== 'empty') expect(await ledger(pool)).toEqual(beforeHistory);
  else expect((await pool.query("SELECT to_regclass('drizzle.__drizzle_migrations') AS ledger")).rows[0].ledger).toBeNull();
  if (baseline === 'workspace') {
    expect((await pool.query('SELECT * FROM workspaces')).rows).toEqual(beforeWorkspaces);
    expect((await pool.query('SELECT * FROM workspace_members')).rows).toEqual(beforeMembers);
    expect((await pool.query('SELECT failed_login_count,locked_until FROM users')).rows).toEqual([{ failed_login_count: 0, locked_until: null }]);
    // Preserve the historical users.id default instead of silently changing it.
    const inserted = await pool.query(`INSERT INTO users(full_name,email) VALUES ('Synthetic Default','default@example.invalid') RETURNING id`);
    expect(inserted.rows[0].id).toBeTruthy();
  }
  if (authBefore) {
    expect((await pool.query('SELECT * FROM users')).rows).toEqual(authBefore.users);
    expect((await pool.query('SELECT * FROM login_attempts')).rows).toEqual(authBefore.attempts);
    expect((await pool.query('SELECT * FROM refresh_tokens')).rows).toEqual(authBefore.refresh);
  }
  const catalog = await shape(pool);
  expect(catalog.relations.filter(r => r.kind === 'r').map(r => r.name)).toEqual([
    'login_attempts', 'refresh_tokens', 'users', 'workspace_members', 'workspaces',
  ]);
  expect(catalog.columns.filter(c => c.relation === 'users').map(c => c.name)).toContain('locked_until');
  expect(catalog.constraints.filter(c => c.definition.startsWith('FOREIGN KEY'))).toHaveLength(4);
  expect(catalog.constraints.every(c => c.validated)).toBe(true);
  const receipt = (await pool.query('SELECT * FROM drizzle.flowboard_reconciliation')).rows;
  expect(await reconcileDatabase(pool)).toEqual({ baseline, changed: false });
  expect(await shape(pool)).toEqual(catalog);
  expect((await pool.query('SELECT * FROM drizzle.flowboard_reconciliation')).rows).toEqual(receipt);
});

it.each(['missing-ledger', 'wrong-default', 'wrong-check', 'wrong-index', 'unknown-ledger', 'extra-trigger'] as const)(
  'rejects %s before changing data or schema', async mismatch => {
    const pool = await setup();
    await applyHistory(pool, 'workspace');
    await seed(pool, true);
    if (mismatch === 'missing-ledger') await pool.query('DROP SCHEMA drizzle CASCADE');
    if (mismatch === 'wrong-default') await pool.query('ALTER TABLE users ALTER COLUMN id DROP DEFAULT');
    if (mismatch === 'wrong-check') await pool.query(`ALTER TABLE workspace_members DROP CONSTRAINT workspace_members_role_valid,
      ADD CONSTRAINT workspace_members_role_valid CHECK (role IN ('OWNER','ADMIN','MEMBER','OTHER'))`);
    if (mismatch === 'wrong-index') await pool.query(`DROP INDEX idx_workspace_members_user;
      CREATE INDEX idx_workspace_members_user ON workspace_members(role)`);
    if (mismatch === 'unknown-ledger') await pool.query("UPDATE drizzle.__drizzle_migrations SET hash='synthetic-invalid-hash'");
    if (mismatch === 'extra-trigger') await pool.query(`CREATE FUNCTION synthetic_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
      CREATE TRIGGER synthetic_trigger BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION synthetic_trigger()`);
    const before = await shape(pool);
    const rows = { users: await userRows(pool), workspaces: (await pool.query('SELECT * FROM workspaces')).rows,
      members: (await pool.query('SELECT * FROM workspace_members')).rows };
    const history = mismatch === 'missing-ledger' ? null : await ledger(pool);
    await expect(reconcileDatabase(pool)).rejects.toBeInstanceOf(BaselineError);
    expect(await shape(pool)).toEqual(before);
    expect(await userRows(pool)).toEqual(rows.users);
    expect((await pool.query('SELECT * FROM workspaces')).rows).toEqual(rows.workspaces);
    expect((await pool.query('SELECT * FROM workspace_members')).rows).toEqual(rows.members);
    if (history) expect(await ledger(pool)).toEqual(history);
    expect((await pool.query("SELECT to_regclass('drizzle.flowboard_reconciliation') AS receipt")).rows[0].receipt).toBeNull();
  });

it('rejects post-reconciliation drift instead of silently treating a receipt as success', async () => {
  const pool = await setup();
  await reconcileDatabase(pool);
  await seed(pool, true);
  await pool.query('ALTER TABLE users ALTER COLUMN failed_login_count SET DEFAULT 5');
  const before = await shape(pool);
  const users = await userRows(pool);
  await expect(reconcileDatabase(pool)).rejects.toBeInstanceOf(BaselineError);
  expect(await shape(pool)).toEqual(before);
  expect(await userRows(pool)).toEqual(users);
});

it('rolls back preceding ALTERs if PostgreSQL denies CREATE during the workspace upgrade', async () => {
  const pool = await setup();
  await applyHistory(pool, 'workspace');
  await seed(pool, true);
  const role = `reconcile_fixture_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE ROLE "${role}" LOGIN`);
  const limitedUrl = new URL(pool.options.connectionString!);
  limitedUrl.username = role;
  const limited = new pg.Pool({ ...pool.options, connectionString: limitedUrl.toString(), user: role });
  try {
    await pool.query(`GRANT USAGE ON SCHEMA public,drizzle TO "${role}";
      GRANT SELECT ON drizzle.__drizzle_migrations TO "${role}";
      ALTER TABLE users OWNER TO "${role}";
      ALTER TABLE workspaces OWNER TO "${role}";
      ALTER TABLE workspace_members OWNER TO "${role}"`);
    const identity = (await limited.query(`SELECT current_user AS username, session_user AS session_username,
      r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolreplication, r.rolbypassrls,
      has_schema_privilege(current_user,'public','CREATE') AS can_create,
      has_schema_privilege(current_user,'public','USAGE') AS can_use,
      (SELECT pg_get_userbyid(relowner)=current_user FROM pg_class WHERE oid='public.users'::regclass) AS owns_users
      FROM pg_roles r WHERE r.rolname=current_user`)).rows;
    expect(identity, 'Rollback fixture must use the restricted role, own users, and lack CREATE/admin privileges').toEqual([{
      username: role, session_username: role, rolsuper: false, rolcreaterole: false,
      rolcreatedb: false, rolreplication: false, rolbypassrls: false,
      can_create: false, can_use: true, owns_users: true,
    }]);
    const before = await shape(pool);
    const users = await userRows(pool);
    const history = await ledger(pool);
    await expect(reconcileDatabase(limited)).rejects.toThrow('rolled back');
    expect(await shape(pool)).toEqual(before);
    expect(await userRows(pool)).toEqual(users);
    expect(await ledger(pool)).toEqual(history);
    expect((await pool.query("SELECT to_regclass('drizzle.flowboard_reconciliation') AS receipt")).rows[0].receipt).toBeNull();
  } finally {
    await limited.end();
    // This randomly named role owns objects only in this test's disposable database.
    await pool.query(`DROP OWNED BY "${role}" CASCADE`);
    await pool.query(`DROP ROLE "${role}"`);
  }
});

it('serializes simultaneous reconciliation attempts without duplicate receipts', async () => {
  const pool = await setup();
  await applyHistory(pool, 'auth');
  await seed(pool, false);
  const results = await Promise.all([reconcileDatabase(pool), reconcileDatabase(pool)]);
  expect(results.map(r => r.changed).sort()).toEqual([false, true]);
  expect((await pool.query('SELECT * FROM drizzle.flowboard_reconciliation')).rows).toHaveLength(1);
});
