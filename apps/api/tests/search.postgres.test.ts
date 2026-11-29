import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { users, workspaces, workspaceMembers, boards, boardMembers, lists, cards } from '../src/db/schema.js';
import { createTokens } from '../src/tokens.js';
import { config } from './helpers.js';
import { requirePbi047Database } from './pbi047-disposable-guard.js';
import { createCurrentTable } from './invitation.ddl.fixture.js';
import { assertSearchDatabaseReady, createSearchRepository } from '../src/search/repository.js';
import { createBoardRepository } from '../src/boards/board.repository.js';
import { createBoardService } from '../src/boards/board.service.js';
import { createWorkspaceRepository } from '../src/repository.js';
import { createCardListReader } from '../src/cards/card-list.js';
import { createCardPostgresRepository } from '../src/cards/card.repository.js';

describe.skipIf(process.env.PBI047_ALLOW_DISPOSABLE !== 'true')('PBI-047 isolated PostgreSQL API', () => {
  let pool: pg.Pool; let app: FastifyInstance;
  const settings = config();
  const actor = randomUUID(), outsider = randomUUID(), workspace = randomUUID();
  const boardIds = Array.from({ length: 4 }, () => randomUUID());
  const listIds = boardIds.map(() => randomUUID());
  let token: string;
  const call = (query: string, access = token) => app.inject({ method: 'GET', url: `/api/search?${query}`,
    headers: access ? { authorization: `Bearer ${access}` } : {} });
  beforeAll(async () => {
    const guarded = requirePbi047Database(process.env);
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false,
      options: '-c statement_timeout=10000 -c lock_timeout=5000' });
    expect((await pool.query('SELECT run_id FROM pbi047_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }]);
    expect((await pool.query('SHOW cluster_name')).rows[0].cluster_name).toBe(`flowboard_pbi047_${guarded.runId}`);
    await createCurrentTable(pool, users);
    for (const migration of ['0002_workspace', '0003_board_children_schema', '0004_card_due_date',
      '0005_gigantic_bucky', '0006_views_schema_and_indexes', '0009_board_archive', '0014_card_attachments']) {
      await pool.query(await readFile(new URL(`../drizzle/${migration}.sql`, import.meta.url), 'utf8'));
    }
    await expect(assertSearchDatabaseReady(pool)).rejects.toThrow('Apply migration 0015');
    await pool.query(await readFile(new URL('../drizzle/0015_global_search.sql', import.meta.url), 'utf8'));
    await assertSearchDatabaseReady(pool);
    await pool.query(await readFile(new URL('../drizzle/0025_card_cover_color.sql', import.meta.url), 'utf8'));
    app = await buildApp({ config: settings, repo: createRepository(pool), searchRepo: createSearchRepository(pool),
      cardRepo: createCardPostgresRepository(pool), readCards: createCardListReader(pool),
      passwords: { hash: async () => 'synthetic', verify: async () => false } });
    await app.ready();
    token = (await createTokens(settings, () => new Date()).issue(actor)).accessToken;
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE users CASCADE');
    const db = drizzle(pool);
    await db.insert(users).values([actor, outsider].map((id, i) => ({ id, fullName: `Synthetic ${i}`, email: `user${i}@example.invalid` })));
    await db.insert(workspaces).values({ id: workspace, name: 'Synthetic', slug: 'synthetic', ownerId: outsider });
    await db.insert(workspaceMembers).values({ workspaceId: workspace, userId: actor, role: 'MEMBER' });
    await db.insert(boards).values(boardIds.map((id, i) => ({ id, workspaceId: workspace,
      name: i === 2 ? 'Private secret Task' : `Task Dự án ${i}`, isArchived: i === 3 })));
    await db.insert(boardMembers).values([0, 1, 3].map(i => ({ boardId: boardIds[i], userId: actor, role: 'Member' })));
    await db.insert(lists).values(listIds.map((id, i) => ({ id, boardId: boardIds[i], title: 'Cần làm', position: i })));
    await db.insert(cards).values(listIds.map((listId, i) => ({ listId, title: `Task Thiết kế Đăng nhập ${i}`,
      description: 'Phát triển API', position: 'a0' })));
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });
  it('requires authentication before searching', async () => {
    expect((await call('q=task', '')).statusCode).toBe(401);
    expect((await call('q=task', 'invalid')).statusCode).toBe(401);
  });
  it('loads the full description of a Card found by its description', async () => {
    const description = 'Khởi tạo dự án mẫu. '.repeat(15) + '\n\nNội dung cuối của mô tả.';
    await pool.query('UPDATE cards SET description=$1 WHERE list_id=$2', [description, listIds[0]]);

    const search = await call('q=khoi%20tao&type=card');
    expect(search.statusCode).toBe(200);
    const [hit] = search.json().data.items;
    expect(hit).toMatchObject({ boardId: boardIds[0], listId: listIds[0], descriptionSnippet: description.slice(0, 200) });

    const boardCards = `/api/boards/${hit.boardId}/cards?archived=false&groupBy=list`;
    const headers = { authorization: `Bearer ${token}` };
    const opened = await app.inject({ url: `${boardCards}&includeDescription=true`, headers });
    expect(opened.statusCode).toBe(200);
    expect(opened.json().data.cards).toEqual([expect.objectContaining({ id: hit.id, description })]);

    const standard = await app.inject({ url: boardCards, headers });
    expect(standard.statusCode).toBe(200);
    expect(standard.json().data.cards[0]).not.toHaveProperty('description');
  });
  it('BDD 2/7: items, metadata and count exclude private and archived boards', async () => {
    const response = await call('q=task');
    expect(response.statusCode).toBe(200);
    expect(response.json().data.pagination.total).toBe(4);
    expect(response.json().data.items.map((item: { boardId: string }) => item.boardId).sort()).toEqual(
      [boardIds[0], boardIds[0], boardIds[1], boardIds[1]].sort());
    expect(response.body).not.toContain('Private secret');
  });
  it('workspace membership is required even with a remaining Board membership', async () => {
    await pool.query('DELETE FROM workspace_members WHERE user_id=$1', [actor]);
    const response = await call('q=task');
    expect(response.statusCode).toBe(200);
    expect(response.json().data.pagination.total).toBe(0);
  });
  it('excludes archived Lists and Cards through the containment joins', async () => {
    await pool.query('UPDATE lists SET is_archived=true WHERE id=$1', [listIds[0]]);
    await pool.query('UPDATE cards SET is_archived=true WHERE list_id=$1', [listIds[1]]);
    const response = await call('q=task');
    expect(response.statusCode).toBe(200);
    expect(response.json().data.items.every((item: { type: string }) => item.type === 'board')).toBe(true);
    expect(response.json().data.pagination.total).toBe(2);
  });
  it('Admin, Member and Observer can read; removed members cannot', async () => {
    for (const role of ['Admin', 'Member', 'Observer']) {
      await pool.query('UPDATE board_members SET role=$1 WHERE user_id=$2', [role, actor]);
      expect((await call('q=task')).json().data.pagination.total).toBe(4);
    }
    await pool.query('DELETE FROM board_members WHERE user_id=$1', [actor]);
    expect((await call('q=task')).json().data.pagination.total).toBe(0);
  });
  it('workspace owner/admin without Board membership gets no implicit Board access', async () => {
    const access = (await createTokens(settings, () => new Date()).issue(outsider)).accessToken;
    for (const role of ['OWNER', 'ADMIN']) {
      await pool.query('DELETE FROM workspace_members WHERE user_id=$1', [outsider]);
      await drizzle(pool).insert(workspaceMembers).values({ workspaceId: workspace, userId: outsider, role });
      const response = await call('q=task', access);
      expect(response.statusCode).toBe(200);
      expect(response.json().data.pagination.total).toBe(0);
      expect(response.body).not.toContain('Private secret');
    }
  });
  it('BDD 1/3: Vietnamese, case and NFD matching preserve original Card context', async () => {
    for (const q of ['thiet ke', 'THIET KE', 'thiết kế', 'thiết kế'.normalize('NFD'), 'dang nhap', 'phat trien']) {
      const response = await call(`q=${encodeURIComponent(q)}`);
      expect(response.statusCode).toBe(200);
      expect(response.json().data.pagination.total).toBe(2);
      expect(response.json().data.items[0]).toMatchObject({ type: 'card',
        boardName: expect.stringContaining('Dự án'), listName: 'Cần làm',
        title: expect.stringContaining('Thiết kế'), descriptionSnippet: 'Phát triển API' });
    }
    expect((await call('q=du%20an&type=board')).json().data.pagination.total).toBe(2);
    await pool.query('UPDATE cards SET title=$1 WHERE list_id=$2', ['Đà đá đa', listIds[0]]);
    expect((await call('q=da&type=card')).json().data.items).toHaveLength(2);
    expect((await call(`q=${encodeURIComponent('đa')}&type=card`)).json().data.items).toHaveLength(2);
  });
  it('does not search List names or Board descriptions as independent hits', async () => {
    await pool.query('UPDATE boards SET description=$1', ['descriptiononly']);
    for (const q of ['can lam', 'descriptiononly']) {
      expect((await call(`q=${encodeURIComponent(q)}`)).json().data.pagination.total).toBe(0);
    }
  });
  it('BDD 4: one stable combined pagination, types and Board filter', async () => {
    const first = (await call('q=task&limit=3')).json().data;
    const second = (await call('q=task&limit=3&page=2')).json().data;
    expect(first.pagination).toEqual({ page: 1, limit: 3, total: 4, totalPages: 2 });
    expect(first.items.map((item: { type: string }) => item.type)).toEqual(['board', 'board', 'card']);
    expect(new Set([...first.items, ...second.items].map(item => item.id)).size).toBe(4);
    expect((await call('q=task&limit=3')).json().data).toEqual(first);
    expect((await call('q=task&page=9')).json().data).toEqual({ items: [],
      pagination: { page: 9, limit: 20, total: 4, totalPages: 1 } });
    for (const type of ['board', 'card']) {
      const response = (await call(`q=task&type=${type}`)).json().data;
      expect(response.items).toHaveLength(2);
      expect(response.items.every((item: { type: string }) => item.type === type)).toBe(true);
    }
    for (const type of ['all', 'board', 'card']) {
      const response = (await call(`q=task&type=${type}&boardId=${boardIds[0]}`)).json().data;
      expect(response.items).toHaveLength(type === 'all' ? 2 : 1);
      expect(response.items.every((item: { boardId: string }) => item.boardId === boardIds[0])).toBe(true);
    }
  });
  it('inaccessible, archived and missing boardId produce identical empty responses', async () => {
    const bodies = [];
    for (const boardId of [boardIds[2], boardIds[3], randomUUID()]) {
      const response = await call(`q=task&boardId=${boardId}`);
      expect(response.statusCode).toBe(200);
      expect(response.json().data.items).toEqual([]);
      expect(response.json().data.pagination.total).toBe(0);
      bodies.push(response.body);
    }
    expect(new Set(bodies).size).toBe(1);
  });
  it('LIKE metacharacters, quotes and SQL-looking input are literal and bound', async () => {
    const db = drizzle(pool);
    const titles = ['100%', 'a_b', 'a\\b', "O'Reilly", "x' OR 1=1 --", '1000', 'axb', 'ab'];
    await db.insert(cards).values(titles.map((title, i) => ({ listId: listIds[0], title, position: `b${i}` })));
    for (const title of titles.slice(0, 5)) {
      const response = await call(`q=${encodeURIComponent(title)}&type=card`);
      expect(response.statusCode).toBe(200);
      expect(response.json().data.items.map((item: { title: string }) => item.title)).toEqual([title]);
      expect(response.json().data.pagination.total).toBe(1);
    }
  });
  it('ties use id and Unicode stored in NFD matches NFC input', async () => {
    await pool.query('UPDATE cards SET title=$1 WHERE list_id=ANY($2::uuid[])', ['Thiết kế'.normalize('NFD'), listIds.slice(0, 2)]);
    const result = (await call(`q=${encodeURIComponent('thiết kế')}&type=card&limit=1`)).json().data;
    const next = (await call(`q=${encodeURIComponent('thiết kế')}&type=card&limit=1&page=2`)).json().data;
    expect(result.pagination.total).toBe(2);
    expect(result.items[0].id < next.items[0].id).toBe(true);
  });
  it('BDD 5 BE boundary: concurrent requests remain independent', async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, (_, i) => call(`q=task&type=${i % 2 ? 'board' : 'card'}`)));
    for (const response of responses) {
      expect(response.statusCode).toBe(200);
      expect(response.json().data.pagination.total).toBe(2);
    }
  });
  it('search visibility matches the existing Board listing service', async () => {
    const db = drizzle(pool);
    const service = createBoardService(createBoardRepository(db), createWorkspaceRepository(db));
    const listed = await service.listBoards({ workspaceId: workspace, userId: actor });
    const response = (await call('q=task&type=board')).json().data;
    expect(response.items.map((item: { id: string }) => item.id).sort()).toEqual(listed.map(board => board.id).sort());
    await pool.query('DELETE FROM workspace_members WHERE user_id=$1', [actor]);
    await expect(service.listBoards({ workspaceId: workspace, userId: actor })).rejects.toMatchObject({ statusCode: 403 });
    expect((await call('q=task')).json().data.pagination.total).toBe(0);
  });
  it('migration replays, preserves extension schema, supports public/extensions and rolls back transactionally', async () => {
    const migration = await readFile(new URL('../drizzle/0015_global_search.sql', import.meta.url), 'utf8');
    await pool.query(migration);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER EXTENSION unaccent SET SCHEMA public');
      await client.query(migration);
      await client.query("SET LOCAL search_path = pg_catalog");
      expect((await client.query("SELECT public.flowboard_search_normalize('Đđ đá ĐÀ ThiẾT KẾ') AS value")).rows[0].value)
        .toBe('dd da da thiet ke');
      expect((await client.query("SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='unaccent'")).rows[0].nspname).toBe('public');
      await client.query('ROLLBACK');
      expect((await client.query("SELECT public.flowboard_search_normalize('Đđ') AS value")).rows[0].value).toBe('dd');
      await client.query('BEGIN');
      await client.query('CREATE ROLE pbi047_runtime NOLOGIN');
      await client.query('GRANT USAGE ON SCHEMA public, extensions TO pbi047_runtime');
      await client.query('GRANT EXECUTE ON FUNCTION public.flowboard_search_normalize(text), extensions.unaccent(regdictionary,text) TO pbi047_runtime');
      await client.query('SET LOCAL ROLE pbi047_runtime');
      await assertSearchDatabaseReady(client);
      await client.query('ROLLBACK');
    } finally { await client.query('ROLLBACK'); client.release(); }
  });
  it('binds user input and uses one statement for count, page and context (no N+1)', async () => {
    const spy = vi.spyOn(pool, 'query');
    try {
      const q = "x' OR 1=1 --";
      const result = await createSearchRepository(pool).search(actor, { q, type: 'all', page: 1, limit: 20 });
      expect(result.pagination.total).toBe(0);
      expect(spy).toHaveBeenCalledTimes(1);
      const [query, values] = spy.mock.calls[0] as unknown as [string | { text: string }, unknown[]];
      const statement = typeof query === 'string' ? query : query.text;
      expect(statement).not.toContain(q);
      expect(values).toContain(q);
      expect(values).toContain(actor);
    } finally { spy.mockRestore(); }
  });
});
