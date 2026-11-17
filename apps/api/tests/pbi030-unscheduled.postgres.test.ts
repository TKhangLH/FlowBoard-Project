import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { SQL, getTableName } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createCardListReader } from '../src/cards/card-list.js';
import { createCardPostgresRepository } from '../src/cards/card.repository.js';
import { createRepository } from '../src/db/repository.js';
import { users, workspaces, boards, boardMembers, lists, cards, cardAssignees, labels, cardLabels } from '../src/db/schema.js';
import { createTokens } from '../src/tokens.js';
import { config } from './helpers.js';
import { requirePbi030Database } from './pbi030-disposable-guard.js';

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
const dialect = new PgDialect();

// Follow the PBI-011 schema-derived setup, without changing its launcher/helper.
// DDL is executed only after both the disposable URL guard and database marker pass.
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

type ListedCard = {
  id: string; listId: string; listTitle: string; title: string; position: string; dueDate: string | null;
  assignees: { userId: string; fullName: string }[];
  labels: { id: string; name: string; color: string }[];
};
type Page = { cards: ListedCard[]; nextOffset: number | null };
const start = '2026-11-01T00:00:00+07:00';
const end = '2026-12-01T00:00:00+07:00';
const dueDate = '2026-11-18T02:00:00.000Z';

// Deliberately no skip/fallback: invoke via test:pbi030:local, never an ambient database URL.
describe('PBI-030 unscheduled API with real PostgreSQL', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let boardId: string;
  let otherBoardId: string;
  let listA: string;
  let listB: string;
  let otherList: string;
  const workspaceId = randomUUID();
  const actors = { Admin: randomUUID(), Member: randomUUID(), Observer: randomUUID(), Outsider: randomUUID() };
  type Actor = keyof typeof actors;
  const tokens = new Map<Actor, string>();
  const settings = config();

  beforeAll(async () => {
    const guarded = requirePbi030Database(process.env);
    pool = new pg.Pool({
      connectionString: guarded.connectionString, ssl: false, max: 5, connectionTimeoutMillis: 3000,
      options: '-c statement_timeout=10000 -c lock_timeout=5000',
    });
    expect((await pool.query('SELECT run_id FROM pbi030_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }]);
    for (const table of [users, workspaces, boards, boardMembers, lists, cards, cardAssignees, labels, cardLabels]) {
      await createCurrentTable(pool, table);
    }
    for (const actor of Object.keys(actors) as Actor[]) {
      await pool.query('INSERT INTO users (id, full_name, email) VALUES ($1, $2, $3)',
        [actors[actor], `Synthetic ${actor}`, `${actor.toLowerCase()}@example.invalid`]);
      tokens.set(actor, (await createTokens(settings, () => new Date()).issue(actors[actor])).accessToken);
    }
    await pool.query('INSERT INTO workspaces (id, name, slug, owner_id) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'Synthetic workspace', `pbi030-${workspaceId}`, actors.Admin]);
    app = await buildApp({
      config: settings, repo: createRepository(pool), cardRepo: createCardPostgresRepository(pool),
      readCards: createCardListReader(pool),
      passwords: { hash: async () => 'unused', verify: async () => false },
    });
    await app.ready();
  });

  beforeEach(async () => {
    boardId = randomUUID();
    otherBoardId = randomUUID();
    [listA, listB] = [randomUUID(), randomUUID()].sort();
    otherList = randomUUID();
    for (const id of [boardId, otherBoardId]) {
      await pool.query('INSERT INTO boards (id, workspace_id, name) VALUES ($1, $2, $3)', [id, workspaceId, 'Synthetic board']);
      for (const role of ['Admin', 'Member', 'Observer'] as const) {
        await pool.query('INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)', [id, actors[role], role]);
      }
    }
    await pool.query(`INSERT INTO lists (id, board_id, title, position) VALUES
      ($1, $2, 'Inbox', 0), ($3, $2, 'Done', 1), ($4, $5, 'Other board', 0)`,
    [listA, boardId, listB, otherList, otherBoardId]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  async function seedCard(listId: string, position: string, date: string | null = null, title = 'Synthetic card') {
    const id = randomUUID();
    await pool.query('INSERT INTO cards (id, list_id, title, position, due_date) VALUES ($1, $2, $3, $4, $5)',
      [id, listId, title, position, date]);
    return id;
  }

  function get(query: Record<string, string> = {}, actor: Actor | null = 'Member', board = boardId) {
    return app.inject({
      url: `/api/boards/${board}/cards?${new URLSearchParams(query)}`,
      headers: actor ? { authorization: `Bearer ${tokens.get(actor)}` } : {},
    });
  }

  async function page(query: Record<string, string> = {}, actor: Actor = 'Member', board = boardId): Promise<Page> {
    const response = await get(query, actor, board);
    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json())).toEqual(['data']);
    expect(Object.keys(response.json().data).sort()).toEqual(['cards', 'nextOffset']);
    return response.json().data;
  }

  const unscheduled = (query: Record<string, string> = {}, actor: Actor = 'Member') =>
    page({ dueDateFilter: 'no_due_date', ...query }, actor);

  function patch(id: string, value: unknown, actor: Actor | null = 'Member') {
    return app.inject({
      method: 'PATCH', url: `/api/cards/${id}/due-date`, payload: { dueDate: value },
      headers: actor ? { authorization: `Bearer ${tokens.get(actor)}` } : {},
    });
  }

  async function persisted(id: string) {
    return (await pool.query('SELECT due_date, updated_at FROM cards WHERE id = $1', [id])).rows[0];
  }

  it('returns an empty terminal page for an empty board', async () => {
    expect(await unscheduled()).toEqual({ cards: [], nextOffset: null });
  });

  it('returns all-null cards with the unchanged list DTO and Kanban order', async () => {
    const second = await seedCard(listA, 'a0');
    const first = await seedCard(listA, 'Z0', null, 'First');
    const third = await seedCard(listB, 'A0');
    const result = await unscheduled();
    expect(result.cards.map(card => card.id)).toEqual([first, second, third]);
    expect(result.nextOffset).toBeNull();
    expect(result.cards[0]).toEqual({
      id: first, listId: listA, listTitle: 'Inbox', title: 'First', position: 'Z0',
      dueDate: null, assignees: [], labels: [],
    });
  });

  it('excludes scheduled cards and cards from other boards', async () => {
    const own = await seedCard(listA, 'a1');
    await seedCard(listA, 'a0', dueDate);
    const foreign = await seedCard(otherList, 'a0');
    expect((await unscheduled()).cards.map(card => card.id)).toEqual([own]);
    expect((await page({ dueDateFilter: 'no_due_date' }, 'Member', otherBoardId)).cards.map(card => card.id)).toEqual([foreign]);
  });

  it('returns no results when every card has a due date', async () => {
    await seedCard(listA, 'a0', dueDate);
    expect(await unscheduled()).toEqual({ cards: [], nextOffset: null });
  });

  it('filters before LIMIT/OFFSET across 50/50/23 cards, with stable list ties and no duplicates', async () => {
    await pool.query('UPDATE lists SET position = 0 WHERE id = $1', [listB]);
    const expected: string[] = [];
    for (const [list, count] of [[listA, 70], [listB, 53]] as const) {
      for (let i = 0; i < count; i++) {
        await seedCard(list, `a${String(i * 2).padStart(4, '0')}`, dueDate);
        expected.push(await seedCard(list, `a${String(i * 2 + 1).padStart(4, '0')}`));
      }
    }
    for (let i = 0; i < 55; i++) await seedCard(otherList, `a${i}`);
    const actual: string[] = [];
    for (const [offset, size, nextOffset] of [[0, 50, 50], [50, 50, 100], [100, 23, null]] as const) {
      const query = { limit: '50', offset: String(offset) };
      const result = await unscheduled(query);
      expect(result.cards).toHaveLength(size);
      expect(result.cards.every(card => card.dueDate === null)).toBe(true);
      expect(result.nextOffset).toBe(nextOffset);
      expect(result.cards.map(card => card.id)).toEqual(expected.slice(offset, offset + size));
      expect(await unscheduled(query)).toEqual(result);
      actual.push(...result.cards.map(card => card.id));
    }
    expect(actual).toEqual(expected);
    expect(new Set(actual).size).toBe(123);
    expect(await unscheduled({ offset: '123' })).toEqual({ cards: [], nextOffset: null });
    expect(await unscheduled({ offset: '999' })).toEqual({ cards: [], nextOffset: null });
    // Exactly limit remaining must not invent a further page.
    expect((await unscheduled({ offset: '73', limit: '50' })).nextOffset).toBeNull();
  });

  it('ANDs listId, assigneeId and labelId, preserving assignee/label DTOs', async () => {
    const label = randomUUID();
    await pool.query('INSERT INTO labels (id, board_id, name, color) VALUES ($1, $2, $3, $4)', [label, boardId, 'Synthetic label', '#123456']);
    const match = await seedCard(listA, 'a0');
    const scheduled = await seedCard(listA, 'a1', dueDate);
    const wrongList = await seedCard(listB, 'a0');
    const noLabel = await seedCard(listA, 'a2');
    const noAssignee = await seedCard(listA, 'a3');
    const plain = await seedCard(listA, 'a4');
    for (const id of [match, scheduled, wrongList, noLabel]) {
      await pool.query('INSERT INTO card_assignees (card_id, board_id, user_id) VALUES ($1, $2, $3)', [id, boardId, actors.Member]);
    }
    for (const id of [match, scheduled, wrongList, noAssignee]) {
      await pool.query('INSERT INTO card_labels (card_id, label_id) VALUES ($1, $2)', [id, label]);
    }
    const result = await unscheduled({ listId: listA, assigneeId: actors.Member, labelId: label, limit: '1' });
    expect(result.cards.map(card => card.id)).toEqual([match]);
    expect(result.nextOffset).toBeNull();
    expect(result.cards[0].assignees).toEqual([{ userId: actors.Member, fullName: 'Synthetic Member' }]);
    expect(result.cards[0].labels).toEqual([{ id: label, name: 'Synthetic label', color: '#123456' }]);
    expect((await unscheduled({ listId: otherList })).cards).toEqual([]);
    expect((await unscheduled({ listId: listA, assigneeId: 'unassigned', labelId: label })).cards.map(card => card.id)).toEqual([noAssignee]);
    expect((await unscheduled({ listId: listA, assigneeId: actors.Member, labelId: 'unlabeled' })).cards.map(card => card.id)).toEqual([noLabel]);
    expect((await unscheduled({ assigneeId: 'unassigned', labelId: 'unlabeled' })).cards.map(card => card.id)).toEqual([plain]);
    expect((await page({ listId: listA, assigneeId: actors.Member, labelId: label })).cards.map(card => card.id)).toEqual([match, scheduled]);
  });

  it('retains AND semantics when no_due_date is combined with a Calendar range', async () => {
    await seedCard(listA, 'a0');
    await seedCard(listA, 'a1', dueDate);
    expect(await unscheduled({ start, end })).toEqual({ cards: [], nextOffset: null });
  });

  it.each(['Admin', 'Member', 'Observer'] as const)('%s can read unscheduled cards', async role => {
    const id = await seedCard(listA, 'a0');
    expect((await unscheduled({}, role)).cards.map(card => card.id)).toEqual([id]);
  });

  it.each([null, 'Outsider'] as const)('rejects reads without authentication/membership (%s)', async actor => {
    await seedCard(listA, 'a0');
    const response = await get({ dueDateFilter: 'no_due_date' }, actor);
    expect(response.statusCode).toBe(actor === null ? 401 : 403);
    expect(response.json().error.code).toBe(actor === null ? 'UNAUTHENTICATED' : 'FORBIDDEN');
    expect(response.json()).not.toHaveProperty('data');
  });

  it.each<Record<string, string>>([
    { dueDateFilter: 'null' }, { dueDate: 'null' }, { limit: '0' }, { limit: '101' },
    { limit: '1.5' }, { offset: '-1' }, { offset: '2147483648' }, { listId: 'bad' },
    { assigneeId: 'bad' }, { labelId: 'bad' }, { sortDirection: 'desc' },
    { start }, { end }, { start: 'bad', end }, { start: end, end: start }, { start, end: start },
  ])('rejects invalid sidebar query (%j)', async query => {
    const response = await get({ dueDateFilter: 'no_due_date', ...query });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it.each(['Admin', 'Member'] as const)('%s can schedule and unschedule through the real PATCH repository', async actor => {
    const id = await seedCard(listA, 'a0');
    expect((await unscheduled()).cards.map(card => card.id)).toEqual([id]);
    const response = await patch(id, dueDate, actor);
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({
      id, listId: listA, title: 'Synthetic card', position: 'a0', dueDate,
      isOverdue: expect.any(Boolean), createdAt: expect.any(String), updatedAt: expect.any(String),
    });
    expect((await persisted(id)).due_date.toISOString()).toBe(dueDate);
    expect(await unscheduled()).toEqual({ cards: [], nextOffset: null });
    expect((await page({ start, end })).cards.map(card => card.id)).toEqual([id]);
    expect((await page({ start: end, end: '2027-01-01T00:00:00Z' })).cards).toEqual([]);

    const removed = await patch(id, null, actor);
    expect(removed.statusCode).toBe(200);
    expect(removed.json().data.dueDate).toBeNull();
    expect((await persisted(id)).due_date).toBeNull();
    expect((await unscheduled()).cards.map(card => card.id)).toEqual([id]);
    expect((await page({ start, end })).cards).toEqual([]);
  });

  it.each([null, 'Outsider', 'Observer'] as const)('denies PATCH without changing stored date or updated_at (%s)', async actor => {
    for (const initial of [null, dueDate]) {
      const id = await seedCard(listA, initial === null ? 'a0' : 'a1', initial);
      const before = await persisted(id);
      const response = await patch(id, initial === null ? dueDate : null, actor);
      expect(response.statusCode).toBe(actor === null ? 401 : 403);
      expect(response.json().error.code).toBe(actor === null ? 'UNAUTHENTICATED' : 'FORBIDDEN');
      expect(await persisted(id)).toEqual(before);
      const ids = (await unscheduled({}, 'Observer')).cards.map(card => card.id);
      expect(ids.includes(id)).toBe(initial === null);
    }
  });

  it('rejects invalid PATCH input and missing cards without modifying data', async () => {
    const id = await seedCard(listA, 'a0');
    const before = await persisted(id);
    for (const input of ['invalid-date', 123, undefined]) {
      const response = await patch(id, input);
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
      expect(await persisted(id)).toEqual(before);
    }
    expect((await patch(randomUUID(), dueDate)).statusCode).toBe(404);
  });

  it('preserves default queries, legacy date filters and half-open Calendar boundaries', async () => {
    const plain = await seedCard(listA, 'a0', null, 'Zulu');
    const atStart = await seedCard(listA, 'a1', '2026-10-31T17:00:00.000Z', 'alpha');
    const atEnd = await seedCard(listA, 'a2', '2026-11-30T17:00:00.000Z', 'Beta');
    const past = await seedCard(listA, 'a3', '2000-01-01T00:00:00Z', 'Past');
    const future = await seedCard(listA, 'a4', '2099-01-01T00:00:00Z', 'Future');
    const donePast = await seedCard(listB, 'a0', '2000-01-01T00:00:00Z', 'Done past');
    expect((await page()).cards.map(card => card.id)).toEqual([plain, atStart, atEnd, past, future, donePast]);
    expect((await page({ start, end })).cards.map(card => card.id)).toEqual([atStart]);
    expect((await page({ dueDateFilter: 'has_due_date' })).cards.map(card => card.id)).toEqual([atStart, atEnd, past, future, donePast]);
    const databaseNow = (await pool.query('SELECT NOW() AS now')).rows[0].now.getTime();
    const dated = [
      [atStart, Date.parse('2026-10-31T17:00:00Z')], [atEnd, Date.parse('2026-11-30T17:00:00Z')],
      [past, Date.parse('2000-01-01T00:00:00Z')], [future, Date.parse('2099-01-01T00:00:00Z')],
    ] as const;
    expect((await page({ dueDateFilter: 'overdue' })).cards.map(card => card.id))
      .toEqual(dated.filter(([, time]) => time < databaseNow).map(([id]) => id));
    expect((await page({ dueDateFilter: 'upcoming' })).cards.map(card => card.id))
      .toEqual(dated.filter(([, time]) => time >= databaseNow).map(([id]) => id));
    expect((await page({ sortBy: 'title', sortDirection: 'asc' })).cards.map(card => card.id))
      .toEqual([atStart, atEnd, donePast, future, past, plain]);
    const ascending = [donePast, past, atStart, atEnd, future, plain];
    expect((await page({ sortBy: 'dueDate' })).cards.map(card => card.id)).toEqual(ascending);
    expect((await page({ sortBy: 'dueDate', sortDirection: 'desc' })).cards.map(card => card.id))
      .toEqual([future, atEnd, atStart, donePast, past, plain]);
    expect((await page({ groupBy: 'list', sortBy: 'dueDate' })).cards.map(card => card.id))
      .toEqual([past, atStart, atEnd, future, plain, donePast]);
  });

  it('preserves deterministic card ID ties when sorting unscheduled cards across lists', async () => {
    const first = await seedCard(listA, 'a0', null, 'Same');
    const second = await seedCard(listB, 'a0', null, 'same');
    const expected = [first, second].sort();
    for (const sortBy of ['title', 'dueDate']) {
      for (const sortDirection of ['asc', 'desc']) {
        const query = { sortBy, sortDirection, limit: '1' };
        const a = await unscheduled(query);
        const b = await unscheduled({ ...query, offset: String(a.nextOffset) });
        expect(a.nextOffset).toBe(1);
        expect(b.nextOffset).toBeNull();
        expect([...a.cards, ...b.cards].map(card => card.id)).toEqual(expected);
      }
    }
  });
});
