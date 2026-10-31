import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { SQL, getTableName } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createBoardRepository } from '../src/boards/board.repository.js';
import { createBoardOperationsRepository } from '../src/authorization/operations.repository.js';
import { createBoardOperations, type BoardOperationsRepository } from '../src/authorization/operations.js';
import { users, workspaces, boards, boardMembers } from '../src/db/schema.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser } from './helpers.js';
import { requireDisposableBoardDatabase } from './disposable-db-guard.js';

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
const dialect = new PgDialect();
/** Test-only DDL from current schema, not a migration/reconciliation claim.
 * Only auth User, Workspace, Board 008 and its membership; no List/Card DDL. */
async function createCurrentTable(pool: pg.Pool, table: PgTable) {
  const meta = getTableConfig(table);
  const definition = meta.columns.map(column => `${quote(column.name)} ${column.getSQLType()}`
    + (column.default !== undefined ? ` DEFAULT ${column.default instanceof SQL ? dialect.sqlToQuery(column.default).sql : String(column.default)}` : '')
    + (column.notNull ? ' NOT NULL' : '') + (column.primary ? ' PRIMARY KEY' : ''));
  for (const pk of meta.primaryKeys) definition.push(`PRIMARY KEY (${pk.columns.map(column => quote(column.name)).join(', ')})`);
  for (const fk of meta.foreignKeys) {
    const reference = fk.reference();
    definition.push(`CONSTRAINT ${quote(fk.getName())} FOREIGN KEY (${reference.columns.map(column => quote(column.name)).join(', ')})`
      + ` REFERENCES ${quote(getTableName(reference.foreignTable))} (${reference.foreignColumns.map(column => quote(column.name)).join(', ')}) ON DELETE ${fk.onDelete ?? 'no action'}`);
  }
  for (const check of meta.checks) definition.push(`CONSTRAINT ${quote(check.name)} CHECK (${dialect.sqlToQuery(check.value).sql})`);
  await pool.query(`CREATE TABLE ${quote(meta.name)} (${definition.join(', ')})`);
  for (const index of meta.indexes) {
    const columns = index.config.columns.map(column => column instanceof SQL
      ? dialect.sqlToQuery(column).sql.replaceAll(`${quote(meta.name)}.`, '') : quote(('name' in column && column.name) || '')).join(', ');
    await pool.query(`CREATE ${index.config.unique ? 'UNIQUE ' : ''}INDEX ${quote(index.config.name!)} ON ${quote(meta.name)} (${columns})`);
  }
}

describe('PBI-009 real PostgreSQL, Board 008 only (disposable launcher required)', () => {
  let pool: pg.Pool | undefined;
  let app: FastifyInstance | undefined;
  let repo: BoardOperationsRepository;
  let boardId: string;
  let workspaceId: string;
  const ids = { Admin: randomUUID(), Member: randomUUID(), Observer: randomUUID(), Guest: randomUUID(), New: randomUUID() };
  const settings = config(); // Synthetic auth configuration, never used for DB connection.
  const tokens = new Map<string, string>();
  beforeAll(async () => {
    const guarded = requireDisposableBoardDatabase(process.env);
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false, max: 10,
      connectionTimeoutMillis: 3000, options: '-c statement_timeout=5000 -c lock_timeout=4000' });
    const identity = (await pool.query('SELECT current_database() AS name, host(inet_server_addr()) AS host')).rows[0];
    expect(identity).toEqual({ name: `flowboard_test_pbi009_${guarded.runId}`, host: '127.0.0.1' });
    expect((await pool.query('SELECT run_id FROM pbi009_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }]);
    for (const table of [users, workspaces, boards, boardMembers]) await createCurrentTable(pool, table);
    repo = createBoardOperationsRepository(pool);
    app = await buildApp({ config: settings, repo: createRepository(pool), boardOperationsRepo: repo,
      passwords: { hash: async () => 'synthetic', verify: async () => false } });
    await app.ready();
    for (const [name, id] of Object.entries(ids)) tokens.set(name, (await createTokens(settings, () => new Date()).issue(id)).accessToken);
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });
  beforeEach(async () => {
    await pool!.query('TRUNCATE boards, workspaces, users CASCADE');
    for (const [name, id] of Object.entries(ids)) {
      const user = { ...fixtureUser(null), id, fullName: name, email: `${id}@example.invalid` };
      await drizzle(pool!).insert(users).values(user);
    }
    workspaceId = randomUUID();
    await drizzle(pool!).insert(workspaces).values({ id: workspaceId, name: 'Disposable Workspace', slug: workspaceId, ownerId: ids.Admin });
    boardId = (await createBoardRepository(drizzle(pool!)).createBoard({ workspaceId, name: 'Board 008' }, ids.Admin)).id;
    await pool!.query('INSERT INTO board_members (board_id, user_id, role) VALUES ($1,$2,$3),($1,$4,$5)',
      [boardId, ids.Member, 'Member', ids.Observer, 'Observer']);
  });
  const call = (name: keyof typeof ids, request: InjectOptions) => app!.inject({ ...request,
    headers: { authorization: `Bearer ${tokens.get(name)}` } });
  const membership = async (id: string) => (await pool!.query('SELECT role FROM board_members WHERE board_id=$1 AND user_id=$2', [boardId, id])).rows[0]?.role;
  const target = () => ({ kind: 'board' as const, boardId });
  const direct = (repository: BoardOperationsRepository = repo) => createBoardOperations(repository);

  it('matches actual Board 008 columns, PK/FK/CHECK and defaults; has no List/Card tables', async () => {
    for (const table of [boards, boardMembers]) {
      const meta = getTableConfig(table);
      const actual = (await pool!.query('SELECT column_name, is_nullable, column_default, udt_name FROM information_schema.columns WHERE table_schema=\'public\' AND table_name=$1 ORDER BY ordinal_position', [meta.name])).rows;
      expect(actual.map(row => row.column_name)).toEqual(meta.columns.map(column => column.name));
      for (const [index, column] of meta.columns.entries()) {
        expect(actual[index].is_nullable).toBe(column.notNull ? 'NO' : 'YES');
        expect(actual[index].column_default !== null).toBe(column.default !== undefined);
      }
    }
    expect((await pool!.query("SELECT to_regclass('public.lists') AS lists, to_regclass('public.cards') AS cards")).rows[0]).toEqual({ lists: null, cards: null });
    expect(await membership(ids.Admin)).toBe('Admin');
    const record = (await pool!.query('SELECT workspace_id, created_at, updated_at FROM boards WHERE id=$1', [boardId])).rows[0];
    expect(record.workspace_id).toBe(workspaceId); expect(record.created_at).toBeInstanceOf(Date); expect(record.updated_at).toBeInstanceOf(Date);
    const constraints = (await pool!.query("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='board_members'::regclass")).rows.map(row => row.definition).join('\n');
    expect(constraints).toContain('PRIMARY KEY (board_id, user_id)');
    expect(constraints).toContain('REFERENCES boards(id) ON DELETE CASCADE');
    expect(constraints).toContain('REFERENCES users(id) ON DELETE CASCADE');
    expect(constraints).toContain('Observer');
    await expect(pool!.query('INSERT INTO board_members (board_id,user_id,role) VALUES ($1,$2,$3)', [boardId, ids.New, 'Owner'])).rejects.toMatchObject({ code: '23514' });
    await expect(pool!.query('INSERT INTO board_members (board_id,user_id,role) VALUES ($1,$2,$3)', [boardId, randomUUID(), 'Member'])).rejects.toMatchObject({ code: '23503' });
    await expect(pool!.query('INSERT INTO boards (name) VALUES ($1)', ['Missing Workspace'])).rejects.toMatchObject({ code: '23502' });
  });
  it('adds/removes real membership, preserves duplicate role and enforces missing user 404', async () => {
    const url = `/api/boards/${boardId}/members`;
    expect((await call('Admin', { method: 'POST', url, payload: { userId: ids.New } })).statusCode).toBe(201);
    expect(await membership(ids.New)).toBe('Member');
    expect((await call('Admin', { method: 'POST', url, payload: { userId: ids.New, role: 'Admin' } })).statusCode).toBe(409);
    expect(await membership(ids.New)).toBe('Member');
    expect((await call('Admin', { method: 'DELETE', url: `${url}/${ids.New}` })).statusCode).toBe(200);
    expect(await membership(ids.New)).toBeUndefined();
    expect((await call('Admin', { method: 'POST', url, payload: { userId: randomUUID(), role: 'Member' } })).statusCode).toBe(404);
  });
  it('role commits immediately change real permissions with the same JWT', async () => {
    // Admin-only Board write is available without unapproved List/Card schema.
    const token = tokens.get('Member');
    const url = `/api/boards/${boardId}/members`;
    expect((await call('Member', { method: 'POST', url, payload: { userId: ids.New } })).statusCode).toBe(403);
    expect((await call('Admin', { method: 'PATCH', url: `${url}/${ids.Member}`, payload: { role: 'Admin' } })).statusCode).toBe(200);
    expect(await membership(ids.Member)).toBe('Admin');
    expect((await call('Member', { method: 'POST', url, payload: { userId: ids.New } })).statusCode).toBe(201);
    expect((await call('Admin', { method: 'PATCH', url: `${url}/${ids.Member}`, payload: { role: 'Observer' } })).statusCode).toBe(200);
    expect(await membership(ids.Member)).toBe('Observer');
    expect((await call('Member', { method: 'DELETE', url: `${url}/${ids.New}` })).statusCode).toBe(403);
    expect((await call('Member', { method: 'GET', url: `/api/boards/${boardId}` })).statusCode).toBe(200);
    expect((await call('Admin', { method: 'DELETE', url: `${url}/${ids.Member}` })).statusCode).toBe(200);
    expect((await call('Member', { method: 'GET', url: `/api/boards/${boardId}` })).statusCode).toBe(403);
    expect(tokens.get('Member')).toBe(token);
    expect((await call('Admin', { method: 'PATCH', url: `${url}/${ids.Observer}`, payload: { role: 'Member' } })).statusCode).toBe(200);
    expect(await membership(ids.Observer)).toBe('Member');
    expect((await call('Observer', { method: 'GET', url: `/api/boards/${boardId}` })).statusCode).toBe(200);
    expect((await call('Observer', { method: 'POST', url, payload: { userId: ids.Guest } })).statusCode).toBe(403);
  });
  it('blocks self deletion/demotion including uppercase UUID and with another Admin', async () => {
    await pool!.query('UPDATE board_members SET role=$1 WHERE board_id=$2 AND user_id=$3', ['Admin', boardId, ids.Member]);
    for (const userId of [ids.Admin, ids.Admin.toUpperCase()]) {
      const url = `/api/boards/${boardId}/members/${userId}`;
      expect((await call('Admin', { method: 'DELETE', url })).statusCode).toBe(403);
      for (const role of ['Member', 'Observer']) expect((await call('Admin', { method: 'PATCH', url, payload: { role } })).statusCode).toBe(403);
      expect(await membership(ids.Admin)).toBe('Admin');
    }
  });
  it('returns real 401/403/404 without modifying Board or membership', async () => {
    const url = `/api/boards/${boardId}`;
    expect((await app!.inject({ method: 'DELETE', url })).statusCode).toBe(401);
    for (const role of ['Member', 'Observer', 'Guest'] as const) {
      expect((await call(role, { method: 'DELETE', url })).statusCode).toBe(403);
      expect((await call(role, { method: 'POST', url: `${url}/members`, payload: { userId: ids.New, role: 'Member' } })).statusCode).toBe(403);
    }
    for (const role of ['Member', 'Observer'] as const) expect((await call(role, { method: 'GET', url })).statusCode).toBe(200);
    expect((await call('Guest', { method: 'GET', url })).statusCode).toBe(403);
    for (const id of [randomUUID(), 'non-existent-board-id']) expect((await call('Admin', { method: 'DELETE', url: `/api/boards/${id}` })).statusCode).toBe(404);
    expect((await call('Admin', { method: 'PATCH', url: `${url}/members/${ids.New}`, payload: { role: 'Member' } })).statusCode).toBe(404);
    expect((await pool!.query('SELECT count(*)::int AS n FROM boards')).rows[0].n).toBe(1);
    expect((await pool!.query('SELECT count(*)::int AS n FROM board_members')).rows[0].n).toBe(3);
  });
  it('deletes Board and its real membership via the 008 cascade', async () => {
    expect((await call('Admin', { method: 'DELETE', url: `/api/boards/${boardId}` })).statusCode).toBe(200);
    expect((await pool!.query('SELECT count(*)::int AS n FROM boards')).rows[0].n).toBe(0);
    expect((await pool!.query('SELECT count(*)::int AS n FROM board_members')).rows[0].n).toBe(0);
    expect((await pool!.query('SELECT count(*)::int AS n FROM workspaces')).rows[0].n).toBe(1);
  });
  it('rolls back a real mutation if the transaction callback fails before commit', async () => {
    await expect(repo.transaction(boardId, async store => {
      await store.execute(boardId, target(), { type: 'changeRole', data: { userId: ids.Member, role: 'Admin' } });
      expect((await store.roles.findRole({ boardId, userId: ids.Member }))?.role).toBe('Admin');
      expect(await membership(ids.Member)).toBe('Member'); // Independent connection sees committed state only.
      throw new Error('Synthetic failure after actual UPDATE');
    })).rejects.toThrow('Synthetic failure after actual UPDATE');
    expect(await membership(ids.Member)).toBe('Member');
    expect((await call('Admin', { method: 'POST', url: `/api/boards/${boardId}/members`, payload: { userId: ids.New } })).statusCode).toBe(201);
  });
  it('API reports failure and PostgreSQL rolls back when a trigger rejects the write', async () => {
    await pool!.query("CREATE FUNCTION pbi009_reject_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic disposable failure'; END $$");
    await pool!.query('CREATE TRIGGER pbi009_reject BEFORE UPDATE ON board_members FOR EACH ROW EXECUTE FUNCTION pbi009_reject_write()');
    try {
      expect((await call('Admin', { method: 'PATCH', url: `/api/boards/${boardId}/members/${ids.Member}`, payload: { role: 'Observer' } })).statusCode).toBe(503);
      expect(await membership(ids.Member)).toBe('Member');
    } finally {
      await pool!.query('DROP TRIGGER pbi009_reject ON board_members'); await pool!.query('DROP FUNCTION pbi009_reject_write()');
    }
  });
  it('production default does not mount any List/Card route or query missing child tables', async () => {
    for (const request of [
      { method: 'POST' as const, url: `/api/boards/${boardId}/lists`, payload: { name: 'Not deployed' } },
      { method: 'PATCH' as const, url: `/api/boards/${boardId}/lists/${randomUUID()}`, payload: { name: 'Not deployed' } },
      { method: 'DELETE' as const, url: `/api/boards/${boardId}/lists/${randomUUID()}` },
      { method: 'POST' as const, url: `/api/boards/${boardId}/lists/${randomUUID()}/cards`, payload: { name: 'Not deployed' } },
      { method: 'PATCH' as const, url: `/api/boards/${boardId}/cards/${randomUUID()}`, payload: { description: 'Not deployed' } },
      { method: 'DELETE' as const, url: `/api/boards/${boardId}/cards/${randomUUID()}` },
    ]) {
      const response = await call('Admin', request); expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ message: 'Không tìm thấy API.' });
    }
    expect((await call('Admin', { method: 'GET', url: `/api/boards/${boardId}` })).statusCode).toBe(200);
  });

  function gate() {
    let open!: () => void;
    const promise = new Promise<void>(resolve => { open = resolve; });
    return { promise, open };
  }
  async function waitForBoardLock() {
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      const blocked = await pool!.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE 'SELECT id, name FROM boards%FOR UPDATE'");
      if (blocked.rows[0].n > 0) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('Expected competing transaction to block on Board lock');
  }
  it.each(['changeRole', 'removeMember'] as const)('revocation first: waiting write reads permission after %s commit and is denied', async type => {
    await pool!.query('UPDATE board_members SET role=$1 WHERE board_id=$2 AND user_id=$3', ['Admin', boardId, ids.Member]);
    const changed = gate(), release = gate();
    const held: BoardOperationsRepository = { transaction: (id, work) => repo.transaction(id, async store => {
      const result = await work(store); changed.open(); await release.promise; return result;
    }) };
    const revocation = direct(held).run({ actor: { userId: ids.Admin }, boardId, target: target(),
      operation: type === 'changeRole' ? { type, data: { userId: ids.Member, role: 'Observer' } } : { type, data: { userId: ids.Member } } });
    let attempted: Promise<unknown> | undefined;
    try {
      await changed.promise;
      expect(await membership(ids.Member)).toBe('Admin'); // Uncommitted revocation is invisible.
      attempted = direct().run({ actor: { userId: ids.Member }, boardId, target: target(), operation: { type: 'addMember', data: { userId: ids.New, role: 'Member' } } });
      // Attach expectation immediately to avoid an unhandled rejection on timeout.
      const denied = expect(attempted).rejects.toMatchObject({ statusCode: 403 });
      await waitForBoardLock();
      release.open(); await revocation; await denied;
      expect(await membership(ids.New)).toBeUndefined();
      expect(await membership(ids.Member)).toBe(type === 'changeRole' ? 'Observer' : undefined);
    } finally { release.open(); await Promise.allSettled([revocation, ...(attempted ? [attempted] : [])]); }
  });
  it('write first: authorized write commits before a waiting revocation; later writes are denied', async () => {
    await pool!.query('UPDATE board_members SET role=$1 WHERE board_id=$2 AND user_id=$3', ['Admin', boardId, ids.Member]);
    const written = gate(), release = gate();
    const held: BoardOperationsRepository = { transaction: (id, work) => repo.transaction(id, async store => {
      const result = await work(store); written.open(); await release.promise; return result;
    }) };
    const write = direct(held).run({ actor: { userId: ids.Member }, boardId, target: target(), operation: { type: 'addMember', data: { userId: ids.New, role: 'Member' } } });
    let revoked: Promise<unknown> | undefined;
    try {
      await written.promise; expect(await membership(ids.New)).toBeUndefined();
      revoked = direct().run({ actor: { userId: ids.Admin }, boardId, target: target(), operation: { type: 'changeRole', data: { userId: ids.Member, role: 'Observer' } } });
      await waitForBoardLock(); release.open(); await write; await revoked;
      expect(await membership(ids.New)).toBe('Member'); expect(await membership(ids.Member)).toBe('Observer');
      await expect(direct().run({ actor: { userId: ids.Member }, boardId, target: target(), operation: { type: 'removeMember', data: { userId: ids.New } } })).rejects.toMatchObject({ statusCode: 403 });
      expect(await membership(ids.New)).toBe('Member');
    } finally { release.open(); await Promise.allSettled([write, ...(revoked ? [revoked] : [])]); }
  });
});
