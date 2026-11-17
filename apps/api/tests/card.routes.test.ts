import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import { createCardListReader } from '../src/cards/card-list.js';
import type { Pool } from 'pg';
import type { CardCreateRepository, CardCreateTransaction, CardRecord } from '../src/cards/card.contracts.js';
import { cardRoutes } from '../src/cards/card.routes.js';
import { createCardService } from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function fixture(role: BoardRole | null = 'Member', readCards?: ReturnType<typeof createCardListReader>) {
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-10-30T00:00:00Z');
  const session = await createTokens(settings, now).issue(user.id);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  const boardId = randomUUID();
  const listId = randomUUID();
  const list = { id: listId, boardId };

  const tx: CardCreateTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => {
        if (role === null) return null;
        return { ...selector, role };
      }),
    },
    resources: {
      findList: vi.fn(async id => (id === listId ? list : null)),
      findCard: vi.fn(async () => null),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: 0, lastKey: null })),
    insertCard: vi.fn(async (data: { boardId: string; listId: string; title: string; position: string }): Promise<CardRecord<string>> => ({
      id: randomUUID(),
      listId: data.listId,
      title: data.title,
      position: data.position,
      createdAt: now(),
      updatedAt: now(),
    })),
  };

  const repository: CardCreateRepository<string> = {
    transaction: async work => work(tx),
  };
  const allocator = createFractionalCardKeyAllocator();
  const service = createCardService(repository, allocator);

  app.register(cardRoutes, { service, readCards });
  await app.ready();

  const url = `/api/boards/${boardId}/lists/${listId}/cards`;
  const headers = { authorization: `Bearer ${session.accessToken}` };

  return { app, user, session, boardId, listId, tx, repository, allocator, service, url, headers };
}

describe('Board card listing', () => {
  const start = '2026-11-01T00:00:00+07:00';
  const end = '2026-12-01T00:00:00+07:00';

  it('returns a flat page and validates the query before reading the board', async () => {
    const readCards = vi.fn(async () => ({ cards: [], nextOffset: null }));
    const { app, boardId, headers, user } = await fixture('Observer', readCards);
    const url = `/api/boards/${boardId}/cards`;

    expect((await app.inject({ url })).statusCode).toBe(401);
    expect((await app.inject({ url: `${url}?limit=101`, headers })).statusCode).toBe(400);
    expect(readCards).not.toHaveBeenCalled();

    const response = await app.inject({ url: `${url}?groupBy=list&sortBy=dueDate&assigneeId=unassigned`, headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: { cards: [], nextOffset: null } });
    expect(readCards).toHaveBeenCalledWith(user.id, boardId, {
      groupBy: 'list', sortBy: 'dueDate', assigneeId: 'unassigned', limit: 50, offset: 0,
    });
  });

  it('denies a non-member before querying cards', async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const readCards = createCardListReader({ query } as unknown as Pick<Pool, 'query'>);
    const { app, boardId, headers } = await fixture(null, readCards);
    const response = await app.inject({ url: `/api/boards/${boardId}/cards`, headers });

    expect(response.statusCode).toBe(403);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls).toEqual([[expect.stringContaining('FROM board_members'), [expect.any(String), boardId]]]);
  });

  it.each([
    { name: 'thiếu end', range: { start } },
    { name: 'thiếu start', range: { end } },
    { name: 'start sai định dạng', range: { start: 'invalid', end } },
    { name: 'end sai định dạng', range: { start, end: 'invalid' } },
    { name: 'start không có múi giờ', range: { start: '2026-11-01T00:00:00', end } },
    { name: 'end không có múi giờ', range: { start, end: '2026-12-01T00:00:00' } },
    { name: 'ngày không tồn tại', range: { start: '2026-11-31T00:00:00+07:00', end } },
    { name: 'start sau end', range: { start: end, end: start } },
    { name: 'hai mốc bằng nhau', range: { start, end: start } },
    { name: 'khác offset nhưng cùng thời điểm', range: { start, end: '2026-10-31T17:00:00Z' } },
    { name: 'start sau end theo thời điểm thực dù chuỗi tăng dần', range: {
      start: '2026-10-31T18:00:00Z', end: '2026-11-01T00:30:00+07:00',
    } },
  ])('PBI-028: trả 400 khi $name trước khi gọi reader', async ({ range }) => {
    const readCards = vi.fn(async () => ({ cards: [], nextOffset: null }));
    const { app, boardId, headers } = await fixture('Observer', readCards);
    const params = new URLSearchParams();
    if (range.start !== undefined) params.set('start', range.start);
    if (range.end !== undefined) params.set('end', range.end);
    const response = await app.inject({ url: `/api/boards/${boardId}/cards?${params}`, headers });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect(readCards).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'tháng 11 theo giờ Việt Nam', start, end },
    { name: 'khác offset, thời điểm tăng dần dù thứ tự chuỗi ngược lại',
      start: '2026-11-01T00:30:00+07:00', end: '2026-10-31T18:00:00Z' },
  ])('PBI-028: chấp nhận $name và chuyển nguyên hai mốc xuống reader', async range => {
    const readCards = vi.fn(async () => ({ cards: [], nextOffset: null }));
    const { app, boardId, headers, user } = await fixture('Observer', readCards);
    const params = new URLSearchParams({ start: range.start, end: range.end });
    const response = await app.inject({ url: `/api/boards/${boardId}/cards?${params}`, headers });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: { cards: [], nextOffset: null } });
    expect(readCards).toHaveBeenCalledExactlyOnceWith(user.id, boardId, {
      start: range.start, end: range.end, limit: 50, offset: 0,
    });
  });

  it('PBI-028: vẫn từ chối sortDirection không có sortBy khi truyền khoảng thời gian', async () => {
    const readCards = vi.fn(async () => ({ cards: [], nextOffset: null }));
    const { app, boardId, headers } = await fixture('Observer', readCards);
    const params = new URLSearchParams({ start, end, sortDirection: 'desc' });
    const response = await app.inject({ url: `/api/boards/${boardId}/cards?${params}`, headers });

    expect(response.statusCode).toBe(400);
    expect(readCards).not.toHaveBeenCalled();
  });

  // Mock chỉ kiểm tra SQL/params và hợp đồng phân trang; không thực thi lọc trên PostgreSQL.
  it.each(['range', 'assigned', 'unassigned'] as const)(
    'PBI-028: SQL mock dùng khoảng nửa mở trong WHERE trước phân trang (%s)',
    async mode => {
      const query = vi.fn(async (sql: string, params?: readonly unknown[]) => ({ rows:
        sql.includes('FROM board_members')
          ? [{ user_id: params?.[0], board_id: params?.[1], role: 'Observer' }] : [],
      }));
      const readCards = createCardListReader({ query } as unknown as Pick<Pool, 'query'>);
      const { app, boardId, listId, user, headers } = await fixture('Observer', readCards);
      const assigneeId = randomUUID();
      const params = new URLSearchParams({ start, end, limit: '2', offset: '4' });
      if (mode === 'assigned') {
        params.set('listId', listId);
        params.set('assigneeId', assigneeId);
        params.set('sortBy', 'dueDate');
        params.set('sortDirection', 'desc');
      } else if (mode === 'unassigned') {
        params.set('assigneeId', 'unassigned');
        params.set('groupBy', 'list');
      }
      const response = await app.inject({ url: `/api/boards/${boardId}/cards?${params}`, headers });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ data: { cards: [], nextOffset: null } });
      expect(query).toHaveBeenCalledTimes(2);
      expect(query.mock.calls[0]).toEqual([expect.stringContaining('FROM board_members'), [user.id, boardId]]);
      const [sql, sqlParams] = query.mock.calls[1];
      const startIndex = mode === 'assigned' ? 4 : 2;
      const endIndex = startIndex + 1;
      expect(sqlParams).toEqual(mode === 'assigned'
        ? [boardId, listId, assigneeId, start, end, 3, 4] : [boardId, start, end, 3, 4]);
      const where = sql.slice(sql.indexOf('FROM lists l JOIN cards c ON c.list_id = l.id'));
      expect(where).toContain('WHERE l.board_id = $1');
      expect(where).toContain(`AND c.due_date >= $${startIndex} AND c.due_date < $${endIndex}`);
      expect(where.indexOf(`c.due_date >= $${startIndex}`)).toBeLessThan(where.indexOf('ORDER BY'));
      expect(where.indexOf(`c.due_date < $${endIndex}`)).toBeLessThan(where.indexOf('LIMIT'));
      expect(where.indexOf(`c.due_date < $${endIndex}`)).toBeLessThan(where.indexOf('OFFSET'));
      expect(where).toContain(`LIMIT $${endIndex + 1} OFFSET $${endIndex + 2}`);
      expect(sql).not.toContain(start);
      expect(sql).not.toContain(end);
      if (mode === 'assigned') {
        expect(where).toContain('l.id = $2');
        expect(where).toContain('ca.user_id = $3');
        expect(where).toContain('ORDER BY c.due_date DESC NULLS LAST');
      } else {
        expect(where).toContain('ORDER BY l.position, l.id, c.position COLLATE "C", c.id');
        if (mode === 'unassigned') expect(where).toContain('NOT EXISTS');
      }
    },
  );

  it('PBI-028: SQL mock giữ hành vi cũ khi không có start/end', async () => {
    const query = vi.fn(async (sql: string, params?: readonly unknown[]) => ({ rows:
      sql.includes('FROM board_members')
        ? [{ user_id: params?.[0], board_id: params?.[1], role: 'Observer' }] : [],
    }));
    const readCards = createCardListReader({ query } as unknown as Pick<Pool, 'query'>);
    const { app, boardId, listId, headers } = await fixture('Observer', readCards);
    const params = new URLSearchParams({ listId, assigneeId: 'unassigned', sortBy: 'title', sortDirection: 'asc' });
    const response = await app.inject({ url: `/api/boards/${boardId}/cards?${params}`, headers });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: { cards: [], nextOffset: null } });
    expect(query).toHaveBeenCalledTimes(2);
    const [sql, sqlParams] = query.mock.calls[1];
    expect(sqlParams).toEqual([boardId, listId, 51, 0]);
    expect(sql).not.toContain('c.due_date >=');
    expect(sql).not.toContain('c.due_date <');
    expect(sql).toContain('WHERE l.board_id = $1 AND l.id = $2 AND NOT EXISTS');
    expect(sql).toContain('ORDER BY lower(c.title) ASC, c.position COLLATE "C", c.id');
    expect(sql).toContain('LIMIT $3 OFFSET $4');
  });

  it('PBI-028: phân trang trên hàng mock trả sẵn giữ khoảng và response envelope', async () => {
    // Các hàng đều nằm trong khoảng; không giả lập hành vi lọc mốc biên hoặc NULL của PostgreSQL.
    const rows = Array.from({ length: 3 }, (_, index) => ({
      id: randomUUID(), title: `Synthetic Calendar Card ${index}`, position: `a${index}`,
      dueDate: '2026-11-15T00:00:00Z', assignees: [], labels: [],
    }));
    let page = 0;
    const query = vi.fn(async (sql: string, params?: readonly unknown[]) => ({ rows:
      sql.includes('FROM board_members')
        ? [{ user_id: params?.[0], board_id: params?.[1], role: 'Observer' }]
        : page++ === 0 ? rows : rows.slice(2),
    }));
    const readCards = createCardListReader({ query } as unknown as Pick<Pool, 'query'>);
    const { app, boardId, headers } = await fixture('Observer', readCards);
    const params = new URLSearchParams({ start, end, limit: '2', offset: '0' });
    const first = await app.inject({ url: `/api/boards/${boardId}/cards?${params}`, headers });

    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ data: { cards: rows.slice(0, 2), nextOffset: 2 } });
    params.set('offset', String(first.json().data.nextOffset));
    const last = await app.inject({ url: `/api/boards/${boardId}/cards?${params}`, headers });
    expect(last.statusCode).toBe(200);
    expect(last.json()).toEqual({ data: { cards: rows.slice(2), nextOffset: null } });
    expect(query).toHaveBeenCalledTimes(4);
    expect(query.mock.calls[1][1]).toEqual([boardId, start, end, 3, 0]);
    expect(query.mock.calls[3][1]).toEqual([boardId, start, end, 3, 2]);
  });
});

describe('Card HTTP Routes and Error Mapping', () => {
  it('creates a card and returns 201 with DTO when authorized and valid', async () => {
    const f = fixture('Member');
    const response = await (await f).app.inject({
      method: 'POST',
      url: (await f).url,
      headers: (await f).headers,
      payload: { title: 'Thiết kế giao diện Đăng nhập' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    const json = response.json();
    expect(json.data).toMatchObject({
      listId: (await f).listId,
      title: 'Thiết kế giao diện Đăng nhập',
      position: 'a0',
    });
    expect(typeof json.data.id).toBe('string');
    expect(typeof json.data.createdAt).toBe('string');
    expect(typeof json.data.updatedAt).toBe('string');
  });

  it('rejects unauthenticated requests with 401', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      payload: { title: 'No token' },
    });
    expect(response.statusCode).toBe(401);
  });

  it.each([
    ['', 'Tiêu đề thẻ không được để trống'],
    ['   ', 'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng'],
    ['x'.repeat(256), 'Tiêu đề thẻ quá dài, tối đa 255 ký tự'],
  ])('rejects invalid title %j with Gherkin message: %s', async (title, expectedMessage) => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.error.message).toBe(expectedMessage);
  });

  it('rejects extra body fields or query params with 400', async () => {
    const f = await fixture('Member');
    const resExtraBody = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Valid title', extraField: true },
    });
    expect(resExtraBody.statusCode).toBe(400);

    const resQuery = await f.app.inject({
      method: 'POST',
      url: `${f.url}?forbidden=true`,
      headers: f.headers,
      payload: { title: 'Valid title' },
    });
    expect(resQuery.statusCode).toBe(400);
  });

  it('returns 403 when user is an Observer or non-member', async () => {
    const f = await fixture('Observer');
    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Observer write' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');
  });

  it('returns 404 when list does not exist', async () => {
    const f = await fixture('Member');
    f.tx.resources.findList = vi.fn(async () => null);

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Missing list' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.message).toBe('Không tìm thấy danh sách.');
  });

  it('returns 404 when board does not exist', async () => {
    const f = await fixture('Member');
    f.tx.lockBoard = vi.fn(async () => false);

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Missing board' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.message).toBe('Không tìm thấy bảng.');
  });

  it('returns 409 when column reaches CARD_MAX_LIMIT (500)', async () => {
    const f = await fixture('Member');
    f.tx.getCardStats = vi.fn(async () => ({ count: 500, lastKey: 'tail' }));

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Card 501' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toBe('Danh sách đã đạt số lượng thẻ tối đa');
  });

  it('sanitizes unexpected internal errors and returns 500 with Gherkin message', async () => {
    const f = await fixture('Member');
    f.tx.insertCard = vi.fn(async () => {
      throw new Error('Database connection unexpectedly dropped');
    });

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Error card' },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json().error.message).toBe('Đã xảy ra lỗi trong quá trình tạo thẻ. Vui lòng thử lại sau.');
  });
});
