import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createArchivedItemsReader, createCardListReader } from '../src/cards/card-list.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardRecord } from '../src/cards/card.contracts.js';
import { createCardPostgresRepository } from '../src/cards/card.repository.js';
import { cardRoutes } from '../src/cards/card.routes.js';
import { createCardService, type CardRepository, type CardTransaction } from '../src/cards/card.service.js';
import { createListPostgresRepository } from '../src/repositories/list.postgres.repository.js';
import type { BoardAuthorization, ListRecord, ListRepository, ListTransaction } from '../src/repositories/list.repository.js';
import { listRoutes } from '../src/routes/list.routes.js';
import { createListService } from '../src/services/list.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function setupArchiveFixture(options: {
  role?: BoardRole | null;
  listExists?: boolean;
  failCardArchive?: boolean;
  failListArchive?: boolean;
} = {}) {
  const {
    role = 'Member',
    listExists = true,
    failCardArchive = false,
    failListArchive = false,
  } = options;

  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-11-13T00:00:00.000Z');
  const session = await createTokens(settings, now).issue(user.id);

  const boardId = randomUUID();
  const listId = randomUUID();
  const cardId = randomUUID();

  let cardArchived = false;
  let cardDeleted = false;
  let listArchived = false;

  const listRecord: ListRecord = {
    id: listId,
    boardId,
    title: 'Cần làm',
    position: 0,
    isArchived: listArchived,
    createdAt: now(),
    updatedAt: now(),
  };

  const cardTx: CardTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => (role === null ? null : { ...selector, role })),
    },
    resources: {
      findList: vi.fn(async id => (listExists && id === listId ? { id: listId, boardId } : null)),
      findCard: vi.fn(async id => (id === cardId && !cardDeleted ? { id: cardId, listId } : null)),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: 1, lastKey: 'a0' })),
    insertCard: vi.fn(async (data): Promise<CardRecord<string>> => ({
      id: randomUUID(),
      listId: data.listId,
      title: data.title,
      position: data.position,
      createdAt: now(),
      updatedAt: now(),
    })),
    updateArchived: vi.fn(async (id: string, isArchived: boolean): Promise<CardRecord<string>> => {
      if (failCardArchive) {
        throw new Error('Simulated card archive database error');
      }
      cardArchived = isArchived;
      return {
        id,
        listId,
        title: 'Thiết kế giao diện Đăng nhập',
        position: 'a0',
        dueDate: null,
        isArchived,
        createdAt: now(),
        updatedAt: new Date('2026-11-13T01:00:00.000Z'),
      };
    }),
    deleteArchivedCard: vi.fn(async (id, targetBoardId) => {
      cardDeleted = id === cardId && targetBoardId === boardId && cardArchived;
      return cardDeleted;
    }),
  };

  const cardRepo: CardRepository<string> = {
    transaction: async work => work(cardTx),
  };
  const cardService = createCardService(cardRepo, createFractionalCardKeyAllocator());

  const listTx: ListTransaction = {
    lockBoard: vi.fn(async id => id === boardId),
    findList: vi.fn(async (bId, lId) => (bId === boardId && lId === listId ? { ...listRecord, isArchived: listArchived } : null)),
    findListById: vi.fn(async id => (id === listId ? { ...listRecord, isArchived: listArchived } : null)),
    titleExists: vi.fn(async () => false),
    getBoardListStats: vi.fn(async () => ({ count: 1, maxPosition: 0 })),
    createList: vi.fn(async input => ({ ...listRecord, ...input, id: randomUUID() })),
    updateTitle: vi.fn(async (_b, _l, title) => ({ ...listRecord, title })),
    updateArchived: vi.fn(async (_bId, _lId, isArchived: boolean): Promise<ListRecord> => {
      if (failListArchive) {
        throw new Error('Simulated list archive database error');
      }
      listArchived = isArchived;
      cardArchived = isArchived;
      return {
        ...listRecord,
        isArchived,
        updatedAt: new Date('2026-11-13T01:00:00.000Z'),
      };
    }),
    countCards: vi.fn(async () => 0),
    deleteListAndCards: vi.fn(async () => {}),
    deleteEmptyList: vi.fn(async () => 'deleted' as const),
  };

  const listRepo: ListRepository = { transaction: work => work(listTx) };
  const listAuth: BoardAuthorization = {
    assertPermission: vi.fn(async (_tx, input) => {
      if (input.actorId !== user.id || input.boardId !== boardId || role === 'Observer' || role === null) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
      }
    }),
  };
  const listService = createListService(listRepo, listAuth);

  const recordedCardQueries: { sql: string; params: unknown[] }[] = [];
  const poolQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM board_members')) {
      if (role === null) return { rows: [] };
      return { rows: [{ user_id: params[0], board_id: params[1], role }] };
    }
    if (sql.includes('FROM lists l JOIN cards c ON c.list_id = l.id')) {
      recordedCardQueries.push({ sql, params });
      if (sql.includes('c.is_archived = TRUE')) {
        return {
          rows: [
            {
              id: cardId,
              listId,
              listTitle: 'Cần làm',
              title: 'Thẻ đã lưu trữ',
              position: 'a0',
              dueDate: null,
              isArchived: true,
              updatedAt: now(),
              assignees: [],
              labels: [],
            },
          ],
        };
      }
      return { rows: [] };
    }
    if (sql.includes('FROM lists l') && sql.includes('l.is_archived = TRUE')) {
      return {
        rows: [
          {
            id: listId,
            boardId,
            title: 'Cần làm',
            position: 0,
            isArchived: true,
            updatedAt: now(),
          },
        ],
      };
    }
    return { rows: [] };
  });

  const pool = { query: poolQuery } as unknown as Pick<Pool, 'query'>;
  const readCards = createCardListReader(pool);
  const readArchivedItems = createArchivedItemsReader(pool);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  app.register(cardRoutes, { service: cardService, readCards, readArchivedItems });
  app.register(listRoutes, { service: listService });
  await app.ready();

  return {
    app,
    boardId,
    listId,
    cardId,
    headers: { authorization: `Bearer ${session.accessToken}` },
    getCardArchived: () => cardArchived,
    getListArchived: () => listArchived,
    recordedCardQueries,
  };
}

describe('[PBI-035] API Lưu trữ (Archive) & Khôi phục (Restore) Thẻ và Danh sách', () => {
  it('permanently deletes an archived card and rejects deleting an active card', async () => {
    const f = await setupArchiveFixture();
    const url = `/api/cards/${f.cardId}`;
    const remove = () => f.app.inject({ method: 'DELETE', url, headers: f.headers });
    const active = await remove();
    expect(active.statusCode).toBe(409);
    expect(active.json().error.code).toBe('CARD_NOT_ARCHIVED');
    expect((await f.app.inject({ method: 'PATCH', url: `${url}/archive`, headers: f.headers })).statusCode).toBe(200);
    const deleted = await remove();
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().data).toEqual({ id: f.cardId, deleted: true });
    expect((await remove()).statusCode).toBe(404);
  });

  it('requires authentication and card-delete permission', async () => {
    const f = await setupArchiveFixture({ role: 'Observer' });
    const url = `/api/cards/${f.cardId}`;
    expect((await f.app.inject({ method: 'DELETE', url })).statusCode).toBe(401);
    expect((await f.app.inject({ method: 'DELETE', url, headers: f.headers })).statusCode).toBe(403);
  });

  it('Scenario 1 & 2: lưu trữ một thẻ (PATCH /api/cards/:id/archive) và khôi phục lại thẻ (PATCH /api/cards/:id/restore)', async () => {
    const f = await setupArchiveFixture({ role: 'Member' });

    const archiveRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/cards/${f.cardId}/archive`,
      headers: f.headers,
      payload: {},
    });
    expect(archiveRes.statusCode).toBe(200);
    expect(archiveRes.json().data).toMatchObject({
      id: f.cardId,
      listId: f.listId,
      isArchived: true,
    });
    expect(f.getCardArchived()).toBe(true);

    const restoreRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/cards/${f.cardId}/restore`,
      headers: f.headers,
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().data).toMatchObject({
      id: f.cardId,
      listId: f.listId,
      isArchived: false,
    });
    expect(f.getCardArchived()).toBe(false);
  });

  it('Scenario 3, 4 & 6: lưu trữ và khôi phục một List (cả thẻ bên trong cũng thay đổi trạng thái theo)', async () => {
    const f = await setupArchiveFixture({ role: 'Admin' });

    const archiveListRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/lists/${f.listId}/archive`,
      headers: f.headers,
    });
    expect(archiveListRes.statusCode).toBe(200);
    expect(archiveListRes.json().data).toMatchObject({
      id: f.listId,
      boardId: f.boardId,
      isArchived: true,
    });
    expect(f.getListArchived()).toBe(true);
    expect(f.getCardArchived()).toBe(true);

    const restoreListRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/boards/${f.boardId}/lists/${f.listId}/restore`,
      headers: f.headers,
    });
    expect(restoreListRes.statusCode).toBe(200);
    expect(restoreListRes.json().data).toMatchObject({
      id: f.listId,
      boardId: f.boardId,
      isArchived: false,
    });
    expect(f.getListArchived()).toBe(false);
    expect(f.getCardArchived()).toBe(false);
  });

  it('Scenario 5: hỗ trợ lọc bỏ mục đã lưu trữ (archived=false) và xem danh sách mục đã lưu trữ (GET /api/boards/:boardId/archived & ?archived=true)', async () => {
    const f = await setupArchiveFixture({ role: 'Observer' });

    const activeCardsRes = await f.app.inject({
      method: 'GET',
      url: `/api/boards/${f.boardId}/cards?archived=false`,
      headers: f.headers,
    });
    expect(activeCardsRes.statusCode).toBe(200);
    expect(f.recordedCardQueries[0].sql).toContain('l.is_archived = FALSE AND c.is_archived = FALSE');

    const archivedCardsRes = await f.app.inject({
      method: 'GET',
      url: `/api/boards/${f.boardId}/cards?archived=true`,
      headers: f.headers,
    });
    expect(archivedCardsRes.statusCode).toBe(200);
    expect(f.recordedCardQueries[1].sql).toContain('(c.is_archived = TRUE OR l.is_archived = TRUE)');

    const archivedMenuRes = await f.app.inject({
      method: 'GET',
      url: `/api/boards/${f.boardId}/archived`,
      headers: f.headers,
    });
    expect(archivedMenuRes.statusCode).toBe(200);
    expect(archivedMenuRes.json().data.cards).toHaveLength(1);
    expect(archivedMenuRes.json().data.lists).toHaveLength(1);
  });

  it('Scenario 7: khôi phục thẻ khi List ban đầu không còn tồn tại trả về 404 kèm thông báo Gherkin chính xác', async () => {
    const f = await setupArchiveFixture({ role: 'Member', listExists: false });

    const res = await f.app.inject({
      method: 'PATCH',
      url: `/api/cards/${f.cardId}/restore`,
      headers: f.headers,
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('LIST_NOT_FOUND');
    expect(res.json().error.message).toBe('Không thể khôi phục thẻ. List ban đầu không còn tồn tại.');
  });

  it('Scenario 8: xử lý lỗi hệ thống 500 khi lưu trữ thẻ hoặc List trả về thông báo chuẩn BDD', async () => {
    const f = await setupArchiveFixture({
      role: 'Member',
      failCardArchive: true,
      failListArchive: true,
    });

    const cardErrRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/cards/${f.cardId}/archive`,
      headers: f.headers,
    });
    expect(cardErrRes.statusCode).toBe(500);
    expect(cardErrRes.json().error.message).toBe('Đã xảy ra lỗi trong quá trình lưu trữ. Vui lòng thử lại sau.');

    const listErrRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/lists/${f.listId}/archive`,
      headers: f.headers,
    });
    expect(listErrRes.statusCode).toBe(500);
    expect(listErrRes.json().error.message).toBe('Đã xảy ra lỗi trong quá trình lưu trữ. Vui lòng thử lại sau.');
  });

  it('Scenario 9: chặn người dùng Observer (403 FORBIDDEN) khi cố lưu trữ/khôi phục thẻ hoặc List', async () => {
    const f = await setupArchiveFixture({ role: 'Observer' });

    const cardRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/cards/${f.cardId}/archive`,
      headers: f.headers,
    });
    expect(cardRes.statusCode).toBe(403);
    expect(cardRes.json().error.code).toBe('FORBIDDEN');

    const listRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/lists/${f.listId}/archive`,
      headers: f.headers,
    });
    expect(listRes.statusCode).toBe(403);
    expect(listRes.json().error.code).toBe('FORBIDDEN');
  });
});

describe('[PBI-035] PostgreSQL Repository Soft-delete Unit Tests', () => {
  it('scopes the permanent delete to an archived card on its authorized board', async () => {
    const cardId = randomUUID();
    const boardId = randomUUID();
    const query = vi.fn(async (sql: string, _params?: unknown[]) => ({
      rows: sql.includes('DELETE') ? [{ id: cardId }] : [],
    }));
    const client = { query, release: vi.fn() } as unknown as PoolClient;
    const repo = createCardPostgresRepository({ connect: async () => client } as Pick<Pool, 'connect'>);

    const removed = await repo.transaction(tx => (tx as CardTransaction<string>).deleteArchivedCard!(cardId, boardId));

    expect(removed).toBe(true);
    const [sql, params] = query.mock.calls.find(([statement]) => statement.includes('DELETE'))!;
    expect(sql).toContain('c.is_archived = TRUE');
    expect(sql).toContain('c.list_id = l.id AND l.board_id = $2');
    expect(params).toEqual([cardId, boardId]);
  });

  it('CardRepository.updateArchived cập nhật cột is_archived không dùng DELETE', async () => {
    const cardId = randomUUID();
    const listId = randomUUID();
    const mockClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes('UPDATE cards') && sql.includes('SET is_archived = $2')) {
          return {
            rows: [
              {
                id: cardId,
                listId,
                title: 'Archived Card',
                position: 'a0',
                dueDate: null,
                isArchived: params?.[1],
                createdAt: new Date('2026-11-13T00:00:00Z'),
                updatedAt: new Date('2026-11-13T00:00:00Z'),
              },
            ],
          };
        }
        return { rows: [] };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;

    const repo = createCardPostgresRepository({
      connect: vi.fn(async () => mockClient),
    } as unknown as Pick<Pool, 'connect'>);

    const updated = await repo.transaction(async tx =>
      (tx as unknown as { updateArchived: (id: string, isArchived: boolean) => Promise<{ isArchived?: boolean }> }).updateArchived(cardId, true),
    );
    expect(updated.isArchived).toBe(true);
    const updateCall = vi.mocked(mockClient.query).mock.calls.find(c => String(c[0]).includes('UPDATE cards'));
    expect(updateCall).toBeDefined();
    expect(String(updateCall?.[0])).not.toContain('DELETE');
  });

  it('ListPostgresRepository.updateArchived cập nhật cả lists.is_archived và cards.is_archived trong cùng transaction', async () => {
    const boardId = randomUUID();
    const listId = randomUUID();
    const mockClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes('UPDATE lists') && sql.includes('SET is_archived = $3')) {
          return {
            rows: [
              {
                id: listId,
                boardId,
                title: 'Archived List',
                position: 0,
                isArchived: params?.[2],
                createdAt: new Date('2026-11-13T00:00:00Z'),
                updatedAt: new Date('2026-11-13T00:00:00Z'),
              },
            ],
          };
        }
        return { rows: [] };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;

    const repo = createListPostgresRepository({
      connect: vi.fn(async () => mockClient),
    } as unknown as Pick<Pool, 'connect'>);

    const updated = await repo.transaction(async tx => tx.updateArchived!(boardId, listId, true));
    expect(updated.isArchived).toBe(true);
    const calls = vi.mocked(mockClient.query).mock.calls.map(c => String(c[0]));
    expect(calls.some(sql => sql.includes('UPDATE lists') && sql.includes('is_archived'))).toBe(true);
    expect(calls.some(sql => sql.includes('UPDATE cards') && sql.includes('is_archived'))).toBe(true);
  });
});

