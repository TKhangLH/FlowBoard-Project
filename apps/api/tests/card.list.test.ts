import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createCardListReader } from '../src/cards/card-list.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardCreateRepository, CardCreateTransaction, CardRecord } from '../src/cards/card.contracts.js';
import { cardRoutes } from '../src/cards/card.routes.js';
import { createCardService } from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

interface MockCardRow {
  id: string;
  listId: string;
  listTitle: string;
  title: string;
  position: string;
  dueDate: Date | string | null;
  assignees: { userId: string; fullName: string }[];
  labels: { id: string; name: string; color: string }[];
}

interface MockBoardListRow {
  id: string;
  title: string;
  position: number;
}

async function setupCardListTest(options: {
  role?: BoardRole | null;
  rows?: MockCardRow[];
  boardLists?: MockBoardListRow[];
  failCardQuery?: boolean;
} = {}) {
  const { role = 'Member', rows = [], boardLists = [], failCardQuery = false } = options;
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-11-10T00:00:00.000Z');
  const session = await createTokens(settings, now).issue(user.id);

  const boardId = randomUUID();
  const listId = randomUUID();

  const recordedCardQueries: { sql: string; params: unknown[] }[] = [];
  const recordedListQueries: { sql: string; params: unknown[] }[] = [];

  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM lists l JOIN cards c ON c.list_id = l.id')) {
      recordedCardQueries.push({ sql, params });
      if (failCardQuery) {
        throw new Error('Simulated database query failure');
      }
      return { rows };
    }

    if (sql.includes('SELECT l.id, l.title, l.position') && sql.includes('FROM lists l')) {
      recordedListQueries.push({ sql, params });
      return { rows: boardLists };
    }

    if (sql.includes('FROM board_members')) {
      if (role === null) return { rows: [] };
      return {
        rows: [{ user_id: params[0], board_id: params[1], role }],
      };
    }

    throw new Error(`Unexpected SQL query in test: ${sql}`);
  });

  const readCards = createCardListReader({ query } as unknown as Pick<Pool, 'query'>);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  const tx: CardCreateTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => (role === null ? null : { ...selector, role })),
    },
    resources: {
      findList: vi.fn(async id => (id === listId ? { id: listId, boardId } : null)),
      findCard: vi.fn(async () => null),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: 0, lastKey: null })),
    insertCard: vi.fn(async (data): Promise<CardRecord<string>> => ({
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
  const service = createCardService(repository, createFractionalCardKeyAllocator());

  app.register(cardRoutes, { service, readCards });
  await app.ready();

  const url = `/api/boards/${boardId}/cards`;
  const headers = { authorization: `Bearer ${session.accessToken}` };

  return {
    app,
    user,
    boardId,
    listId,
    url,
    headers,
    query,
    recordedCardQueries,
    recordedListQueries,
  };
}

describe('[PBI-020 & PBI-024] API Danh sách thẻ dùng chung cho Table View & List View (GET /api/boards/:boardId/cards)', () => {
  it('trả về danh sách thẻ phẳng mặc định theo thứ tự Kanban (l.position, c.position COLLATE "C")', async () => {
    const cardAId = randomUUID();
    const cardBId = randomUUID();
    const listTodoId = randomUUID();
    const assigneeId = randomUUID();
    const labelId = randomUUID();

    const f = await setupCardListTest({
      role: 'Member',
      rows: [
        {
          id: cardAId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Thiết kế UI đăng nhập',
          position: 'a0',
          dueDate: new Date('2026-12-31T17:00:00.000Z'),
          assignees: [{ userId: assigneeId, fullName: 'Nguyễn Văn A' }],
          labels: [{ id: labelId, name: 'Feature', color: 'green' }],
        },
        {
          id: cardBId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Viết tài liệu API',
          position: 'a1',
          dueDate: null,
          assignees: [],
          labels: [],
        },
      ],
    });

    const response = await f.app.inject({
      method: 'GET',
      url: f.url,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      data: {
        cards: [
          {
            id: cardAId,
            listId: listTodoId,
            listTitle: 'Cần làm',
            title: 'Thiết kế UI đăng nhập',
            position: 'a0',
            dueDate: '2026-12-31T17:00:00.000Z',
            assignees: [{ userId: assigneeId, fullName: 'Nguyễn Văn A' }],
            labels: [{ id: labelId, name: 'Feature', color: 'green' }],
          },
          {
            id: cardBId,
            listId: listTodoId,
            listTitle: 'Cần làm',
            title: 'Viết tài liệu API',
            position: 'a1',
            dueDate: null,
            assignees: [],
            labels: [],
          },
        ],
        nextOffset: null,
      },
    });

    expect(f.recordedCardQueries).toHaveLength(1);
    expect(f.recordedCardQueries[0].sql).toContain('ORDER BY l.position, l.id, c.position COLLATE "C", c.id');
    expect(f.recordedCardQueries[0].params).toEqual([f.boardId, 51, 0]);
  });

  it('Edge case: trả về mảng cards rỗng và nextOffset = null khi Board không có thẻ nào', async () => {
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const response = await f.app.inject({
      method: 'GET',
      url: f.url,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: {
        cards: [],
        nextOffset: null,
      },
    });
  });

  it('Edge case: hiển thị đúng thẻ thiếu thông tin tùy chọn (không có hạn chót, không có người phụ trách, không có nhãn)', async () => {
    const cardId = randomUUID();
    const listId = randomUUID();

    const f = await setupCardListTest({
      role: 'Observer',
      rows: [
        {
          id: cardId,
          listId,
          listTitle: 'Cần làm',
          title: 'Thẻ thiếu thông tin',
          position: 'a0',
          dueDate: null,
          assignees: [],
          labels: [],
        },
      ],
    });

    const response = await f.app.inject({
      method: 'GET',
      url: f.url,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.cards).toHaveLength(1);
    expect(body.data.cards[0]).toEqual({
      id: cardId,
      listId,
      listTitle: 'Cần làm',
      title: 'Thẻ thiếu thông tin',
      position: 'a0',
      dueDate: null,
      assignees: [],
      labels: [],
    });
  });

  it('hỗ trợ lọc thẻ theo cột trạng thái (listId)', async () => {
    const targetListId = randomUUID();
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?listId=${targetListId}`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(f.recordedCardQueries).toHaveLength(1);
    expect(f.recordedCardQueries[0].sql).toContain('l.board_id = $1 AND l.id = $2');
    expect(f.recordedCardQueries[0].params).toEqual([f.boardId, targetListId, 51, 0]);
  });

  it('hỗ trợ lọc thẻ theo thành viên phụ trách cụ thể (assigneeId là UUID)', async () => {
    const assigneeId = randomUUID();
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?assigneeId=${assigneeId}`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(f.recordedCardQueries).toHaveLength(1);
    expect(f.recordedCardQueries[0].sql).toContain('EXISTS (SELECT 1 FROM card_assignees ca');
    expect(f.recordedCardQueries[0].sql).toContain('ca.user_id = $2');
    expect(f.recordedCardQueries[0].params).toEqual([f.boardId, assigneeId, 51, 0]);
  });

  it('Edge case: hỗ trợ lọc thẻ chưa có người được gán (assigneeId=unassigned)', async () => {
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?assigneeId=unassigned`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(f.recordedCardQueries).toHaveLength(1);
    expect(f.recordedCardQueries[0].sql).toContain('NOT EXISTS (SELECT 1 FROM card_assignees ca WHERE ca.card_id = c.id AND ca.board_id = l.board_id)');
    expect(f.recordedCardQueries[0].params).toEqual([f.boardId, 51, 0]);
  });

  it('hỗ trợ sắp xếp theo tiêu đề thẻ tăng dần và giảm dần (sortBy=title)', async () => {
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const resAsc = await f.app.inject({
      method: 'GET',
      url: `${f.url}?sortBy=title&sortDirection=asc`,
      headers: f.headers,
    });
    expect(resAsc.statusCode).toBe(200);
    expect(f.recordedCardQueries[0].sql).toContain('ORDER BY lower(c.title) ASC, c.position COLLATE "C", c.id');

    const resDesc = await f.app.inject({
      method: 'GET',
      url: `${f.url}?sortBy=title&sortDirection=desc`,
      headers: f.headers,
    });
    expect(resDesc.statusCode).toBe(200);
    expect(f.recordedCardQueries[1].sql).toContain('ORDER BY lower(c.title) DESC, c.position COLLATE "C", c.id');
  });

  it('hỗ trợ sắp xếp theo hạn chót (sortBy=dueDate) với NULLS LAST cho cả asc và desc', async () => {
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const resAsc = await f.app.inject({
      method: 'GET',
      url: `${f.url}?sortBy=dueDate&sortDirection=asc`,
      headers: f.headers,
    });
    expect(resAsc.statusCode).toBe(200);
    expect(f.recordedCardQueries[0].sql).toContain('ORDER BY c.due_date ASC NULLS LAST, c.position COLLATE "C", c.id');

    const resDesc = await f.app.inject({
      method: 'GET',
      url: `${f.url}?sortBy=dueDate&sortDirection=desc`,
      headers: f.headers,
    });
    expect(resDesc.statusCode).toBe(200);
    expect(f.recordedCardQueries[1].sql).toContain('ORDER BY c.due_date DESC NULLS LAST, c.position COLLATE "C", c.id');
  });

  it('hỗ trợ kết hợp gom nhóm theo cột (groupBy=list) và sắp xếp theo hạn chót', async () => {
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?groupBy=list&sortBy=dueDate&sortDirection=asc`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(f.recordedCardQueries[0].sql).toContain('ORDER BY l.position, l.id, c.due_date ASC NULLS LAST, c.position COLLATE "C", c.id');
  });

  it('hỗ trợ phân trang: tính đúng nextOffset khi còn trang tiếp theo và trả null ở trang cuối', async () => {
    const makeRow = (idx: number): MockCardRow => ({
      id: randomUUID(),
      listId: randomUUID(),
      listTitle: 'Cần làm',
      title: `Task ${idx}`,
      position: `a${idx}`,
      dueDate: null,
      assignees: [],
      labels: [],
    });

    // Khi limit=2, reader truy vấn limit + 1 = 3 dòng để kiểm tra còn trang sau không
    const fHasMore = await setupCardListTest({
      role: 'Member',
      rows: [makeRow(1), makeRow(2), makeRow(3)],
    });

    const resPage1 = await fHasMore.app.inject({
      method: 'GET',
      url: `${fHasMore.url}?limit=2&offset=10`,
      headers: fHasMore.headers,
    });

    expect(resPage1.statusCode).toBe(200);
    expect(resPage1.json().data.cards).toHaveLength(2);
    expect(resPage1.json().data.nextOffset).toBe(12);

    // Trang cuối chỉ trả về <= limit dòng
    const fLastPage = await setupCardListTest({
      role: 'Member',
      rows: [makeRow(1), makeRow(2)],
    });

    const resPageLast = await fLastPage.app.inject({
      method: 'GET',
      url: `${fLastPage.url}?limit=2&offset=12`,
      headers: fLastPage.headers,
    });

    expect(resPageLast.statusCode).toBe(200);
    expect(resPageLast.json().data.cards).toHaveLength(2);
    expect(resPageLast.json().data.nextOffset).toBeNull();
  });

  it('cho phép cả 3 vai trò Admin, Member và Observer đọc danh sách thẻ của Board', async () => {
    for (const role of ['Admin', 'Member', 'Observer'] as const) {
      const f = await setupCardListTest({ role, rows: [] });
      const response = await f.app.inject({
        method: 'GET',
        url: f.url,
        headers: f.headers,
      });
      expect(response.statusCode).toBe(200);
    }
  });

  it('từ chối truy vấn với 400 VALIDATION_ERROR khi truyền sortDirection nhưng thiếu sortBy, hoặc tham số sai kiểu', async () => {
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    for (const invalidQuery of [
      'sortDirection=asc',
      'sortBy=invalidField',
      'groupBy=invalidGroup',
      'limit=0',
      'limit=101',
      'offset=-1',
      'listId=not-a-uuid',
      'assigneeId=not-a-uuid',
      'labelId=not-a-uuid',
      'dueDateFilter=invalid_filter',
      'unknownParam=1',
    ]) {
      const res = await f.app.inject({
        method: 'GET',
        url: `${f.url}?${invalidQuery}`,
        headers: f.headers,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }

    expect(f.recordedCardQueries).toHaveLength(0);
  });

  it('[PBI-022] hỗ trợ lọc thẻ theo nhãn cụ thể (labelId=<UUID>) và thẻ chưa gắn nhãn (labelId=unlabeled)', async () => {
    const labelId = randomUUID();
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const resByLabel = await f.app.inject({
      method: 'GET',
      url: `${f.url}?labelId=${labelId}`,
      headers: f.headers,
    });
    expect(resByLabel.statusCode).toBe(200);
    expect(f.recordedCardQueries[0].sql).toContain('EXISTS (SELECT 1 FROM card_labels cl JOIN labels lbl ON lbl.id = cl.label_id');
    expect(f.recordedCardQueries[0].sql).toContain('cl.label_id = $2');
    expect(f.recordedCardQueries[0].params).toEqual([f.boardId, labelId, 51, 0]);

    const resUnlabeled = await f.app.inject({
      method: 'GET',
      url: `${f.url}?labelId=unlabeled`,
      headers: f.headers,
    });
    expect(resUnlabeled.statusCode).toBe(200);
    expect(f.recordedCardQueries[1].sql).toContain('NOT EXISTS (SELECT 1 FROM card_labels cl JOIN labels lbl ON lbl.id = cl.label_id');
    expect(f.recordedCardQueries[1].params).toEqual([f.boardId, 51, 0]);
  });

  it('[PBI-022] hỗ trợ lọc thẻ theo trạng thái hạn chót (dueDateFilter: overdue, upcoming, no_due_date, has_due_date)', async () => {
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const resOverdue = await f.app.inject({
      method: 'GET',
      url: `${f.url}?dueDateFilter=overdue`,
      headers: f.headers,
    });
    expect(resOverdue.statusCode).toBe(200);
    expect(f.recordedCardQueries[0].sql).toContain("c.due_date IS NOT NULL AND c.due_date < NOW() AND lower(btrim(l.title)) NOT IN ('done', 'hoàn thành')");

    const resUpcoming = await f.app.inject({
      method: 'GET',
      url: `${f.url}?dueDateFilter=upcoming`,
      headers: f.headers,
    });
    expect(resUpcoming.statusCode).toBe(200);
    expect(f.recordedCardQueries[1].sql).toContain('c.due_date IS NOT NULL AND c.due_date >= NOW()');

    const resNoDueDate = await f.app.inject({
      method: 'GET',
      url: `${f.url}?dueDateFilter=no_due_date`,
      headers: f.headers,
    });
    expect(resNoDueDate.statusCode).toBe(200);
    expect(f.recordedCardQueries[2].sql).toContain('c.due_date IS NULL');

    const resHasDueDate = await f.app.inject({
      method: 'GET',
      url: `${f.url}?dueDateFilter=has_due_date`,
      headers: f.headers,
    });
    expect(resHasDueDate.statusCode).toBe(200);
    expect(f.recordedCardQueries[3].sql).toContain('c.due_date IS NOT NULL');
  });

  it('[PBI-022 Scenario 5] hỗ trợ kết hợp đồng thời nhiều bộ lọc (listId + assigneeId + labelId + dueDateFilter + sortBy)', async () => {
    const listId = randomUUID();
    const assigneeId = randomUUID();
    const labelId = randomUUID();
    const f = await setupCardListTest({ role: 'Member', rows: [] });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?listId=${listId}&assigneeId=${assigneeId}&labelId=${labelId}&dueDateFilter=upcoming&sortBy=dueDate&sortDirection=asc`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(f.recordedCardQueries).toHaveLength(1);
    const { sql, params } = f.recordedCardQueries[0];
    expect(sql).toContain('l.board_id = $1');
    expect(sql).toContain('l.id = $2');
    expect(sql).toContain('ca.user_id = $3');
    expect(sql).toContain('cl.label_id = $4');
    expect(sql).toContain('c.due_date IS NOT NULL AND c.due_date >= NOW()');
    expect(sql).toContain('ORDER BY c.due_date ASC NULLS LAST, c.position COLLATE "C", c.id');
    expect(params).toEqual([f.boardId, listId, assigneeId, labelId, 51, 0]);
  });

  it('[PBI-022 Scenario 9] trả về thông báo lỗi chuẩn BDD khi gặp lỗi 500 trong quá trình sắp xếp (có sortBy)', async () => {
    const f = await setupCardListTest({
      role: 'Member',
      failCardQuery: true,
    });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?sortBy=title&sortDirection=desc`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi trong quá trình sắp xếp. Vui lòng thử lại sau.',
      },
    });
  });

  it('xử lý lỗi hệ thống khi truy vấn DB thất bại: trả về 500 kèm thông báo tiếng Việt chuẩn', async () => {
    const f = await setupCardListTest({
      role: 'Member',
      failCardQuery: true,
    });

    const response = await f.app.inject({
      method: 'GET',
      url: f.url,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi khi tải danh sách thẻ. Vui lòng thử lại sau.',
      },
    });
  });

  it('[PBI-025 Scenario 1, 2 & 4] gom nhóm thẻ theo từng List (groupBy=list) và giữ nguyên nhóm List rỗng với trạng thái "Không có thẻ"', async () => {
    const listTodoId = randomUUID();
    const listDoingId = randomUUID();
    const listDoneId = randomUUID();
    const cardUiId = randomUUID();
    const cardApiId = randomUUID();

    const f = await setupCardListTest({
      role: 'Member',
      boardLists: [
        { id: listTodoId, title: 'Cần làm', position: 0 },
        { id: listDoingId, title: 'Đang thực hiện', position: 1 },
        { id: listDoneId, title: 'Hoàn thành', position: 2 },
      ],
      rows: [
        {
          id: cardUiId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Thiết kế UI',
          position: 'a0',
          dueDate: null,
          assignees: [],
          labels: [],
        },
        {
          id: cardApiId,
          listId: listDoingId,
          listTitle: 'Đang thực hiện',
          title: 'Phát triển API',
          position: 'a0',
          dueDate: null,
          assignees: [],
          labels: [],
        },
      ],
    });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?groupBy=list`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.emptyBoardListsMessage).toBeNull();
    expect(body.data.lists).toEqual([
      { id: listTodoId, title: 'Cần làm', position: 0 },
      { id: listDoingId, title: 'Đang thực hiện', position: 1 },
      { id: listDoneId, title: 'Hoàn thành', position: 2 },
    ]);
    expect(body.data.groups).toHaveLength(3);
    expect(body.data.groups[0]).toMatchObject({
      groupKey: listTodoId,
      listId: listTodoId,
      title: 'Cần làm',
      position: 0,
      isEmpty: false,
      emptyMessage: null,
    });
    expect(body.data.groups[0].cards).toHaveLength(1);
    expect(body.data.groups[0].cards[0].title).toBe('Thiết kế UI');

    expect(body.data.groups[1]).toMatchObject({
      groupKey: listDoingId,
      listId: listDoingId,
      title: 'Đang thực hiện',
      position: 1,
      isEmpty: false,
      emptyMessage: null,
    });
    expect(body.data.groups[1].cards).toHaveLength(1);
    expect(body.data.groups[1].cards[0].title).toBe('Phát triển API');

    // List "Hoàn thành" rỗng vẫn xuất hiện với emptyMessage = "Không có thẻ"
    expect(body.data.groups[2]).toEqual({
      groupKey: listDoneId,
      listId: listDoneId,
      title: 'Hoàn thành',
      position: 2,
      isEmpty: true,
      emptyMessage: 'Không có thẻ',
      cards: [],
    });
  });

  it('[PBI-025 Scenario 3] trả về thông báo "Board này chưa có danh sách nào để gom nhóm" khi Board không có List nào', async () => {
    const f = await setupCardListTest({
      role: 'Member',
      boardLists: [],
      rows: [],
    });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?groupBy=list`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: {
        cards: [],
        nextOffset: null,
        lists: [],
        groups: [],
        emptyBoardListsMessage: 'Board này chưa có danh sách nào để gom nhóm',
      },
    });
  });

  it('[PBI-026 Scenario 1 & 2] gom nhóm thẻ theo Thành viên phụ trách (groupBy=assignee) và nhóm "Không có người được gán"', async () => {
    const listTodoId = randomUUID();
    const userAId = randomUUID();
    const userBId = randomUUID();
    const cardDesignId = randomUUID();
    const cardTestId = randomUUID();
    const cardApiId = randomUUID();
    const cardReviewId = randomUUID();

    const f = await setupCardListTest({
      role: 'Member',
      rows: [
        {
          id: cardDesignId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Thẻ Thiết kế',
          position: 'a0',
          dueDate: null,
          assignees: [{ userId: userAId, fullName: 'Nguyễn Văn A' }],
          labels: [],
        },
        {
          id: cardTestId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Thẻ Viết Test',
          position: 'a1',
          dueDate: null,
          assignees: [{ userId: userAId, fullName: 'Nguyễn Văn A' }],
          labels: [],
        },
        {
          id: cardApiId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Thẻ Phát triển API',
          position: 'a2',
          dueDate: null,
          assignees: [{ userId: userBId, fullName: 'Trần Thị B' }],
          labels: [],
        },
        {
          id: cardReviewId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Thẻ Đánh giá',
          position: 'a3',
          dueDate: null,
          assignees: [],
          labels: [],
        },
      ],
    });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?groupBy=assignee`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.groups).toHaveLength(3);
    expect(body.data.groups[0]).toMatchObject({
      groupKey: userAId,
      assigneeId: userAId,
      title: 'Nguyễn Văn A',
      isUnassigned: false,
    });
    expect(body.data.groups[0].cards.map((c: { title: string }) => c.title)).toEqual([
      'Thẻ Thiết kế',
      'Thẻ Viết Test',
    ]);

    expect(body.data.groups[1]).toMatchObject({
      groupKey: userBId,
      assigneeId: userBId,
      title: 'Trần Thị B',
      isUnassigned: false,
    });
    expect(body.data.groups[1].cards.map((c: { title: string }) => c.title)).toEqual([
      'Thẻ Phát triển API',
    ]);

    expect(body.data.groups[2]).toMatchObject({
      groupKey: 'unassigned',
      assigneeId: null,
      title: 'Không có người được gán',
      isUnassigned: true,
    });
    expect(body.data.groups[2].cards.map((c: { title: string }) => c.title)).toEqual([
      'Thẻ Đánh giá',
    ]);
  });

  it('[PBI-026 Scenario 3 & 4] khi không có thẻ nào được gán hoặc thành viên đã bị xóa khỏi Board, thẻ hiển thị trong nhóm "Không có người được gán" và không xuất hiện nhóm thành viên đã xóa', async () => {
    const listTodoId = randomUUID();
    const cardRemovedMemberId = randomUUID();

    const f = await setupCardListTest({
      role: 'Member',
      rows: [
        {
          id: cardRemovedMemberId,
          listId: listTodoId,
          listTitle: 'Cần làm',
          title: 'Thẻ của thành viên đã xóa',
          position: 'a0',
          dueDate: null,
          // Do SQL lọc theo EXISTS (... FROM board_members bm ...), thẻ của thành viên đã rời Board có assignees = []
          assignees: [],
          labels: [],
        },
      ],
    });

    const response = await f.app.inject({
      method: 'GET',
      url: `${f.url}?groupBy=assignee`,
      headers: f.headers,
    });

    expect(response.statusCode).toBe(200);
    // Kiểm tra SQL bắt buộc kiểm tra thành viên còn thuộc board_members của Board
    expect(f.recordedCardQueries[0].sql).toContain(
      'EXISTS (SELECT 1 FROM board_members bm WHERE bm.board_id = l.board_id AND bm.user_id = ca.user_id)',
    );

    const body = response.json();
    expect(body.data.groups).toHaveLength(1);
    expect(body.data.groups[0]).toMatchObject({
      groupKey: 'unassigned',
      assigneeId: null,
      title: 'Không có người được gán',
      isUnassigned: true,
    });
    expect(body.data.groups[0].cards[0].title).toBe('Thẻ của thành viên đã xóa');
  });
});

