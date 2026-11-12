import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createCardListReader } from '../src/cards/card-list.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import { createCardPostgresRepository } from '../src/cards/card.repository.js';
import { createCardService } from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { requireDisposableCardDatabase } from './disposable-db-guard.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

describe.skipIf(!process.env.CARD_DISPOSABLE_ID)('[PBI-027] real PostgreSQL calendar grouping', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let headers: { authorization: string };
  const user = fixtureUser(null);
  const boardId = randomUUID(), otherBoardId = randomUUID();
  const todoId = randomUUID(), doneId = randomUUID(), otherListId = randomUUID();
  const labelId = randomUUID();
  let instant = '2026-11-13T12:00:00Z'; // Friday
  let sequence = 0;

  beforeAll(async () => {
    const guarded = requireDisposableCardDatabase(process.env);
    pool = new pg.Pool({
      connectionString: guarded.connectionString, ssl: false, max: 1,
      connectionTimeoutMillis: 3000,
      options: '-c search_path=pg_temp -c statement_timeout=10000',
    });
    expect((await pool.query('SELECT run_id FROM public.pbi011_disposable_marker')).rows)
      .toEqual([{ run_id: guarded.runId }]);
    
    await pool.query(`
      CREATE TEMP TABLE boards (id uuid PRIMARY KEY);
      CREATE TEMP TABLE board_members (board_id uuid, user_id uuid, role text);
      CREATE TEMP TABLE lists (id uuid PRIMARY KEY, board_id uuid, title text, position integer);
      CREATE TEMP TABLE cards (id uuid PRIMARY KEY, list_id uuid, title text, position text,
        due_date timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
        UNIQUE (list_id, position));
      CREATE TEMP TABLE users (id uuid PRIMARY KEY, full_name text);
      CREATE TEMP TABLE card_assignees (card_id uuid, board_id uuid, user_id uuid, assigned_at timestamptz);
      CREATE TEMP TABLE labels (id uuid PRIMARY KEY, board_id uuid, name text, color text);
      CREATE TEMP TABLE card_labels (card_id uuid, label_id uuid);
    `);
    const settings = config();
    const authRepo = new MemoryRepository();
    authRepo.users.set(user.id, user);
    const now = () => new Date('2026-11-13T12:00:00Z');
    headers = { authorization: `Bearer ${(await createTokens(settings, now).issue(user.id)).accessToken}` };
    app = await buildApp({
      config: settings, repo: authRepo, now,
      passwords: { hash: async () => 'unused', verify: async () => false },
      cardService: createCardService(createCardPostgresRepository(pool), createFractionalCardKeyAllocator()),
      readCards: createCardListReader(pool, () => new Date(instant)),
    });
    await app.ready();
  });

  beforeEach(async () => {
    instant = '2026-11-13T12:00:00Z';
    sequence = 0;
    await pool.query(`TRUNCATE pg_temp.cards, pg_temp.lists, pg_temp.board_members,
      pg_temp.boards, pg_temp.users, pg_temp.card_assignees, pg_temp.labels, pg_temp.card_labels`);
    await pool.query('INSERT INTO boards VALUES ($1), ($2)', [boardId, otherBoardId]);
    await pool.query("INSERT INTO board_members VALUES ($1, $2, 'Member')", [boardId, user.id]);
    await pool.query("INSERT INTO users VALUES ($1, 'Synthetic user')", [user.id]);
    await pool.query(`INSERT INTO lists VALUES
      ($1, $4, 'Todo', 0), ($2, $4, 'Done', 1), ($3, $5, 'Other board', 0)`,
    [todoId, doneId, otherListId, boardId, otherBoardId]);
    await pool.query("INSERT INTO labels VALUES ($1, $2, 'Synthetic', 'green')", [labelId, boardId]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end(); 

  async function card(dueDate: string | null, options: {
    listId?: string; title?: string; position?: string; id?: string;
  } = {}) {
    const id = options.id ?? randomUUID();
    await pool.query('INSERT INTO cards (id, list_id, title, position, due_date) VALUES ($1, $2, $3, $4, $5)',
      [id, options.listId ?? todoId, options.title ?? 'Synthetic card',
        options.position ?? `a${String(++sequence).padStart(4, '0')}`, dueDate]);
    return id;
  }

  async function read(extra: Record<string, string> = {}) {
    const query = new URLSearchParams({ groupBy: 'dueDate', timeZone: 'UTC', ...extra });
    const response = await app.inject({ url: `/api/boards/${boardId}/cards?${query}`, headers });
    expect(response.statusCode).toBe(200);
    return response.json().data as {
      cards: { id: string; dueDate: string | null; dueDateGroup?: string; listTitle: string;
        assignees: { userId: string }[]; labels: { id: string }[] }[];
      nextOffset: number | null;
    };
  }

  it('phân 5 nhóm trên mọi list (kể cả Done), đúng thứ tự trước LIMIT và giữ đủ DTO', async () => {
    const noDate = await card(null);
    const later = await card('2099-12-31T00:00:00Z');
    const week = await card('2026-11-15T12:00:00Z');
    const today = await card('2026-11-13T23:59:59.999Z');
    const overdue = await card('2026-11-12T23:59:59.999Z', { listId: doneId });
    await card('2026-11-12T00:00:00Z', { listId: otherListId });
    await pool.query('INSERT INTO card_assignees VALUES ($1, $2, $3, now())', [today, boardId, user.id]);
    await pool.query('INSERT INTO card_labels VALUES ($1, $2)', [today, labelId]);
    const result = await read();
    expect(result.cards.map(c => c.id)).toEqual([overdue, today, week, later, noDate]);
    expect(result.cards.map(c => c.dueDateGroup)).toEqual(['overdue', 'today', 'this_week', 'later', 'no_due_date']);
    expect(result.cards[0].listTitle).toBe('Done');
    expect(result.cards[1].assignees).toEqual([{ userId: user.id, fullName: 'Synthetic user' }]);
    expect(result.cards[1].labels).toEqual([{ id: labelId, name: 'Synthetic', color: 'green' }]);
    expect(Object.keys(result.cards[1]).sort()).toEqual([
      'id', 'title', 'position', 'dueDate', 'dueDateGroup', 'listId', 'listTitle', 'assignees', 'labels',
    ].sort());
    const page = await read({ limit: '2' });
    expect(page.cards.map(c => c.id)).toEqual([overdue, today]);
    expect(page.nextOffset).toBe(2);
  });

  it('board trống, tất cả null và tương lai xa', async () => {
    expect(await read()).toEqual({ cards: [], nextOffset: null });
    await card(null);
    await card(null);
    expect((await read()).cards.map(c => c.dueDateGroup)).toEqual(['no_due_date', 'no_due_date']);
    await card('2200-01-01T00:00:00Z');
    expect((await read()).cards[0].dueDateGroup).toBe('later');
  });

  it.each([
    ['2026-11-12T23:59:59.999Z', 'overdue'], ['2026-11-13T00:00:00Z', 'today'],
    ['2026-11-13T23:59:59.999Z', 'today'], ['2026-11-14T00:00:00Z', 'this_week'],
    ['2026-11-15T23:59:59.999Z', 'this_week'], ['2026-11-16T00:00:00Z', 'later'],
  ])('mốc nửa mở: %s → %s', async (dueDate, expected) => {
    await card(dueDate);
    expect((await read()).cards[0].dueDateGroup).toBe(expected);
  });

  it('Chủ nhật: ngày mai là thứ Hai, this_week rỗng', async () => {
    instant = '2026-11-15T12:00:00Z';
    await card('2026-11-15T23:59:59.999Z');
    await card('2026-11-16T00:00:00Z');
    expect((await read()).cards.map(c => c.dueDateGroup)).toEqual(['today', 'later']);
  });

  it('thứ Hai: tuần kế tiếp cách 7 ngày', async () => {
    instant = '2026-11-16T00:00:00Z';
    await card('2026-11-17T00:00:00Z');
    await card('2026-11-22T23:59:59.999Z');
    await card('2026-11-23T00:00:00Z');
    expect((await read()).cards.map(c => c.dueDateGroup)).toEqual(['this_week', 'this_week', 'later']);
  });

  it('cùng UTC nhưng khác múi giờ và không phụ thuộc TimeZone của session PostgreSQL', async () => {
    instant = '2026-11-13T01:00:00Z';
    await card('2026-11-13T09:00:00Z');
    expect((await read({ timeZone: 'UTC' })).cards[0].dueDateGroup).toBe('today');
    expect((await read({ timeZone: 'America/Los_Angeles' })).cards[0].dueDateGroup).toBe('this_week');
    await pool.query("SET TIME ZONE 'Pacific/Auckland'");
    try {
      expect((await read({ timeZone: 'UTC' })).cards[0].dueDateGroup).toBe('today');
      expect((await read({ timeZone: 'America/Los_Angeles' })).cards[0].dueDateGroup).toBe('this_week');
    } finally {
      await pool.query("SET TIME ZONE 'UTC'");
    }
  });

  it.each([
    // New York spring forward (23h day) and fall back (25h day), both Sundays.
    ['2026-03-08T12:00:00Z', '2026-03-08T04:59:59.999Z', 'overdue'],
    ['2026-03-08T12:00:00Z', '2026-03-08T05:00:00Z', 'today'],
    ['2026-03-08T12:00:00Z', '2026-03-09T03:59:59.999Z', 'today'],
    ['2026-03-08T12:00:00Z', '2026-03-09T04:00:00Z', 'later'],
    ['2026-11-01T12:00:00Z', '2026-11-01T03:59:59.999Z', 'overdue'],
    ['2026-11-01T12:00:00Z', '2026-11-01T04:00:00Z', 'today'],
    ['2026-11-01T12:00:00Z', '2026-11-01T05:30:00Z', 'today'],
    ['2026-11-01T12:00:00Z', '2026-11-01T06:30:00Z', 'today'],
    ['2026-11-01T12:00:00Z', '2026-11-02T04:59:59.999Z', 'today'],
    ['2026-11-01T12:00:00Z', '2026-11-02T05:00:00Z', 'later'],
  ])('DST ở New York: now=%s due=%s → %s', async (now, dueDate, expected) => {
    instant = now;
    await card(dueDate);
    expect((await read({ timeZone: 'America/New_York' })).cards[0].dueDateGroup).toBe(expected);
  });

  it('phân trang ổn định qua nhóm, position trùng giữa list, UUID phá hòa', async () => {
    const ids = [
      '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004',
    ];
    await card('2026-11-13T12:00:00Z', { id: ids[2], listId: doneId, position: 'a0' });
    await card('2026-11-13T12:00:00Z', { id: ids[1], position: 'a1' });
    await card('2026-11-13T12:00:00Z', { id: ids[0], position: 'a0' });
    await card(null, { id: ids[3] });
    const query = { sortBy: 'dueDate', sortDirection: 'desc', limit: '2' };
    const first = await read(query);
    const second = await read({ ...query, offset: String(first.nextOffset) });
    expect(first.cards.map(c => c.id)).toEqual([ids[0], ids[2]]);
    expect(second.cards.map(c => c.id)).toEqual([ids[1], ids[3]]);
    expect(second.nextOffset).toBeNull();
    expect((await read(query)).cards).toEqual(first.cards);
    expect((await read({ ...query, offset: '4' })).cards).toEqual([]);
  });

  it.each(['asc', 'desc'])('sort title/dueDate %s chỉ sắp trong nhóm', async sortDirection => {
    const overdue = await card('2026-11-12T00:00:00Z', { title: 'Z' });
    const a = await card('2026-11-13T01:00:00Z', { title: 'A', position: 'a2' });
    const b = await card('2026-11-13T23:00:00Z', { title: 'B', position: 'a1' });
    const noDate = await card(null, { title: 'A' });
    for (const sortBy of ['title', 'dueDate']) {
      expect((await read({ sortBy, sortDirection })).cards.map(c => c.id))
        .toEqual([overdue, ...(sortDirection === 'asc' ? [a, b] : [b, a]), noDate]);
    }
  });

  it('mọi bộ lọc vẫn AND và lọc overdue loại Done như cũ', async () => {
    const match = await card('2026-11-13T12:00:00Z');
    await card('2026-11-13T12:00:00Z');
    await pool.query('INSERT INTO card_assignees VALUES ($1, $2, $3, now())', [match, boardId, user.id]);
    await pool.query('INSERT INTO card_labels VALUES ($1, $2)', [match, labelId]);
    expect((await read({ listId: todoId, assigneeId: user.id, labelId,
      dueDateFilter: 'has_due_date', start: '2026-11-13T12:00:00Z', end: '2026-11-14T00:00:00Z',
    })).cards.map(c => c.id)).toEqual([match]);
    expect((await read({ assigneeId: 'unassigned', labelId: 'unlabeled' })).cards).toHaveLength(1);
    expect((await read({ start: '2026-11-13T00:00:00Z', end: '2026-11-13T12:00:00Z',
      labelId, assigneeId: user.id })).cards).toEqual([]);
    const pastTodo = await card('2000-01-01T00:00:00Z');
    const pastDone = await card('2000-01-01T00:00:00Z', { listId: doneId });
    expect((await read()).cards.map(c => c.id)).toContain(pastDone);
    const overdue = (await read({ dueDateFilter: 'overdue' })).cards.map(c => c.id);
    expect(overdue).toContain(pastTodo);
    expect(overdue).not.toContain(pastDone);
    await card(null);
    expect((await read({ dueDateFilter: 'no_due_date' })).cards.map(c => c.dueDateGroup)).toEqual(['no_due_date']);
  });

  it.each(['Admin', 'Member', 'Observer'])('cho %s đọc, chặn người ngoài board', async role => {
    await pool.query('UPDATE board_members SET role = $1', [role]);
    await read();
    const anonymous = await app.inject({ url: `/api/boards/${boardId}/cards?groupBy=dueDate&timeZone=UTC` });
    expect(anonymous.statusCode).toBe(401);
    await pool.query('DELETE FROM pg_temp.board_members');
    const denied = await app.inject({ url: `/api/boards/${boardId}/cards?groupBy=dueDate&timeZone=UTC`, headers });
    expect(denied.statusCode).toBe(403);
  });

  it('PATCH Today lưu PostgreSQL đúng .999 rồi GET phân loại today', async () => {
    const id = await card(null);
    const dueDate = '2026-11-13T16:59:59.999Z';
    const response = await app.inject({ method: 'PATCH', url: `/api/cards/${id}/due-date`, headers,
      payload: { dueDate } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.dueDate).toBe(dueDate);
    const stored = (await pool.query('SELECT due_date FROM pg_temp.cards WHERE id = $1', [id])).rows[0];
    expect(stored.due_date.toISOString()).toBe(dueDate);
    expect((await read({ timeZone: 'Asia/Ho_Chi_Minh' })).cards[0].dueDateGroup).toBe('today');
  });

  it('mặc định và groupBy=list giữ thứ tự list và không thêm dueDateGroup', async () => {
    const todo = await card(null);
    const done = await card('2000-01-01T00:00:00Z', { listId: doneId });
    for (const suffix of ['', '?groupBy=list&sortBy=dueDate']) {
      const response = await app.inject({ url: `/api/boards/${boardId}/cards${suffix}`, headers });
      expect(response.statusCode).toBe(200);
      expect(response.json().data.cards.map((c: { id: string }) => c.id)).toEqual([todo, done]);
      for (const row of response.json().data.cards) expect(row).not.toHaveProperty('dueDateGroup');
    }
  });
});
