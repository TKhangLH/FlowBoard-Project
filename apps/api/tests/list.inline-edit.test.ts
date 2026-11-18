import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { listRoutes } from '../src/routes/list.routes.js';
import { createListService } from '../src/services/list.service.js';
import type { BoardAuthorization, ListRecord, ListRepository, ListTransaction } from '../src/repositories/list.repository.js';
import { createListPostgresRepository } from '../src/repositories/list.postgres.repository.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function fixture(userRole: 'Admin' | 'Member' | 'Observer' | null = 'Member') {
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-10-29T00:00:00Z');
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
  let currentTitle = 'Cần làm';
  const list: ListRecord = {
    id: listId,
    boardId,
    title: currentTitle,
    position: 0,
    createdAt: now(),
    updatedAt: now(),
  };

  const existingTitles = new Set<string>(['Đang làm', 'Hoàn thành']);

  const tx: ListTransaction = {
    lockBoard: vi.fn(async id => id === boardId),
    findList: vi.fn(async (board: string, id: string) => (board === boardId && id === listId ? list : null)),
    findListById: vi.fn(async (id: string) => (id === listId ? list : null)),
    titleExists: vi.fn(async (_board: string, title: string, excludeListId?: string) => {
      if (excludeListId === listId && title === currentTitle) return false;
      return existingTitles.has(title);
    }),
    getBoardListStats: vi.fn(async () => ({ count: 3, maxPosition: 2 })),
    createList: vi.fn(async input => ({ ...list, ...input, id: randomUUID() })),
    updateTitle: vi.fn(async (_board: string, _id: string, title: string) => {
      currentTitle = title;
      list.title = title;
      return { ...list, title, updatedAt: new Date('2026-10-29T01:00:00Z') };
    }),
    countCards: vi.fn(async () => 0),
    deleteListAndCards: vi.fn(async () => {}),
    deleteEmptyList: vi.fn(async (): Promise<'deleted' | 'not-empty'> => 'deleted'),
  };

  const repo: ListRepository = { transaction: work => work(tx) };
  const authorization: BoardAuthorization = {
    assertPermission: vi.fn(async (_tx, input) => {
      if (input.actorId !== user.id || input.boardId !== boardId) {
        throw Object.assign(new Error('Private error'), { statusCode: 403 });
      }
      if (userRole === 'Observer' || userRole === null) {
        throw Object.assign(new Error('Private error'), { statusCode: 403 });
      }
    }),
  };

  const service = createListService(repo, authorization);
  app.register(listRoutes, { service });
  await app.ready();

  const url = `/api/lists/${listId}`;
  const headers = { authorization: `Bearer ${session.accessToken}` };

  return {
    app,
    user,
    session,
    boardId,
    listId,
    list,
    tx,
    repo,
    authorization,
    service,
    url,
    headers,
    getCurrentTitle: () => currentTitle,
    existingTitles,
  };
}

describe('[PBI-023] API Sửa nhanh tên cột Inline (PATCH /api/lists/:id)', () => {
  it('đổi tên cột thành công khi là Member và trả về 200 kèm DTO', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'To Do' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const json = response.json();
    expect(json.data).toMatchObject({
      id: f.listId,
      boardId: f.boardId,
      title: 'To Do',
      position: 0,
    });
    expect(f.getCurrentTitle()).toBe('To Do');
  });

  it('đổi tên cột thành công khi gửi trường name thay vì title', async () => {
    const f = await fixture('Admin');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { name: '  Cần làm ngay  ' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.title).toBe('Cần làm ngay');
    expect(f.getCurrentTitle()).toBe('Cần làm ngay');
  });

  it('thất bại khi tên mới rỗng hoặc chỉ chứa khoảng trắng: trả về 400 kèm thông báo chính xác', async () => {
    const f = await fixture('Member');

    for (const payload of [{ title: '' }, { title: '   ' }, { name: '   ' }]) {
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).toBe('Tên cột không được để trống hoặc chỉ chứa khoảng trắng');
      expect(f.getCurrentTitle()).toBe('Cần làm');
    }
  });

  it('thất bại khi tên cột vượt quá LIST_NAME_MAX_LENGTH (255): trả về 400 kèm thông báo chính xác', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'x'.repeat(256) },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toBe('Tên danh sách quá dài, tối đa 255 ký tự');
    expect(f.getCurrentTitle()).toBe('Cần làm');
  });

  it('thất bại khi trùng tên với cột khác trong cùng Board: trả về HTTP 409 kèm thông báo chính xác', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Đang làm' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toBe('Tên danh sách đã tồn tại trong bảng này.');
    expect(f.getCurrentTitle()).toBe('Cần làm');
  });

  it('chặn Observer bằng Guard PBI-009: trả về HTTP 403', async () => {
    const f = await fixture('Observer');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Observer Rename' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');
    expect(f.getCurrentTitle()).toBe('Cần làm');
  });

  it('chặn yêu cầu chưa xác thực: trả về HTTP 401', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      payload: { title: 'No auth' },
    });

    expect(response.statusCode).toBe(401);
  });

  it('trả về HTTP 404 khi danh sách không tồn tại', async () => {
    const f = await fixture('Member');
    f.tx.findListById = vi.fn(async () => null);

    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Valid New Title' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.message).toBe('Không tìm thấy danh sách.');
  });

  it('xử lý lỗi hệ thống: trả về HTTP 500 kèm thông báo chuẩn', async () => {
    const f = await fixture('Member');
    f.tx.updateTitle = vi.fn(async () => {
      throw new Error('Database connection severed');
    });

    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Valid New Title' },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json().error.message).toBe('Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.');
  });
});

describe('[PBI-023] List PostgreSQL Repository Unit Tests', () => {
  it('thực thi findListById và updateTitle chính xác với pg client query', async () => {
    const listId = randomUUID();
    const boardId = randomUUID();

    const mockClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }
        if (sql.includes('FROM lists') && sql.includes('WHERE id = $1')) {
          return {
            rows: [
              {
                id: listId,
                boardId,
                title: 'Tên ban đầu',
                position: 1,
                createdAt: new Date('2026-10-29T00:00:00Z'),
                updatedAt: new Date('2026-10-29T00:00:00Z'),
              },
            ],
          };
        }
        if (sql.includes('UPDATE lists')) {
          return {
            rows: [
              {
                id: listId,
                boardId,
                title: params?.[2] ?? 'Tên mới',
                position: 1,
                createdAt: new Date('2026-10-29T00:00:00Z'),
                updatedAt: new Date('2026-10-29T01:00:00Z'),
              },
            ],
          };
        }
        return { rows: [] };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;

    const mockPool = {
      connect: vi.fn(async () => mockClient),
    } as unknown as Pick<Pool, 'connect'>;

    const repo = createListPostgresRepository(mockPool);

    const result = await repo.transaction(async tx => {
      const found = await tx.findListById!(listId);
      expect(found).not.toBeNull();
      expect(found?.title).toBe('Tên ban đầu');

      return tx.updateTitle(boardId, listId, 'Tên cập nhật');
    });

    expect(result.title).toBe('Tên cập nhật');
    expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
    expect(mockClient.release).toHaveBeenCalled();
  });

  it('rollback và giải phóng connection khi xảy ra lỗi trong transaction', async () => {
    const mockClient = {
      query: vi.fn(async (sql: string) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        throw new Error('Simulated query failure');
      }),
      release: vi.fn(),
    } as unknown as PoolClient;

    const mockPool = {
      connect: vi.fn(async () => mockClient),
    } as unknown as Pick<Pool, 'connect'>;

    const repo = createListPostgresRepository(mockPool);

    await expect(
      repo.transaction(async tx => {
        return tx.updateTitle(randomUUID(), randomUUID(), 'Title');
      }),
    ).rejects.toThrow('Simulated query failure');

    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalled();
  });

  it('deletes a confirmed List by its board-scoped ID inside a transaction', async () => {
    const boardId = randomUUID();
    const listId = randomUUID();
    const mockClient = {
      query: vi.fn(async (sql: string) => {
        if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
        if (sql.includes('SELECT id FROM lists')) return { rows: [{ id: listId }] };
        if (sql.startsWith('DELETE FROM lists')) return { rows: [] };
        return { rows: [] };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;
    const mockPool = { connect: vi.fn(async () => mockClient) } as unknown as Pick<Pool, 'connect'>;
    const repo = createListPostgresRepository(mockPool);

    await repo.transaction(tx => tx.deleteListAndCards(boardId, listId));

    expect(mockClient.query).toHaveBeenCalledWith(
      'SELECT id FROM lists WHERE id = $1 AND board_id = $2 FOR UPDATE',
      [listId, boardId],
    );
    expect(mockClient.query).toHaveBeenCalledWith(
      'DELETE FROM lists WHERE id = $1 AND board_id = $2',
      [listId, boardId],
    );
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
  });
});
