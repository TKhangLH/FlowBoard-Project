import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardMoveRepository, CardMoveTransaction, CardRecord } from '../src/cards/card.contracts.js';
import { cardRoutes } from '../src/cards/card.routes.js';
import { createCardService } from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function fixture(role: BoardRole | null = 'Member') {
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
  const otherBoardId = randomUUID();
  const sourceListId = randomUUID();
  const targetListId = randomUUID();
  const foreignListId = randomUUID();
  const cardId = randomUUID();

  const sourceList = { id: sourceListId, boardId };
  const targetList = { id: targetListId, boardId };
  const foreignList = { id: foreignListId, boardId: otherBoardId };

  let currentListId: string = sourceListId;
  let currentPosition = 'a0';

  const tx: CardMoveTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => {
        if (role === null) return null;
        if (selector.boardId === boardId) {
          return { ...selector, role };
        }
        return null;
      }),
    },
    resources: {
      findList: vi.fn(async id => {
        if (id === sourceListId) return sourceList;
        if (id === targetListId) return targetList;
        if (id === foreignListId) return foreignList;
        return null;
      }),
      findCard: vi.fn(async id => (id === cardId ? { id: cardId, listId: currentListId } : null)),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: 1, lastKey: 'a0' })),
    insertCard: vi.fn(async (data: { boardId: string; listId: string; title: string; position: string }): Promise<CardRecord<string>> => ({
      id: randomUUID(),
      listId: data.listId,
      title: data.title,
      position: data.position,
      createdAt: now(),
      updatedAt: now(),
    })),
    updateTitle: vi.fn(async (id: string, title: string): Promise<CardRecord<string>> => ({
      id,
      listId: currentListId,
      title,
      position: currentPosition,
      createdAt: now(),
      updatedAt: new Date('2026-10-30T01:00:00Z'),
    })),
    moveCard: vi.fn(async (data: { cardId: string; listId: string; position: string }): Promise<CardRecord<string>> => {
      currentListId = data.listId;
      currentPosition = data.position;
      return {
        id: data.cardId,
        listId: data.listId,
        title: 'Thiết kế UI',
        position: data.position,
        createdAt: now(),
        updatedAt: new Date('2026-10-30T01:00:00Z'),
      };
    }),
  };

  const repository: CardMoveRepository<string> = {
    transaction: async work => work(tx),
  };
  const allocator = createFractionalCardKeyAllocator();
  const service = createCardService(repository, allocator);

  app.register(cardRoutes, { service });
  await app.ready();

  const url = `/api/cards/${cardId}/move`;
  const headers = { authorization: `Bearer ${session.accessToken}` };

  return {
    app,
    user,
    session,
    boardId,
    otherBoardId,
    sourceListId,
    targetListId,
    foreignListId,
    cardId,
    tx,
    repository,
    allocator,
    service,
    url,
    headers,
    getCurrentListId: () => currentListId,
    getCurrentPosition: () => currentPosition,
  };
}

describe('[PBI-012] API Kéo-thả và Di chuyển Thẻ (PATCH /api/cards/:id/move)', () => {
  describe('I. Kịch bản thành công (Happy Paths)', () => {
    it('di chuyển thẻ sang cột khác (List A -> List B) thành công với Member (200)', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const json = response.json();
      expect(json.data).toMatchObject({
        id: f.cardId,
        listId: f.targetListId,
        position: 'a0',
        title: 'Thiết kế UI',
      });
      expect(f.getCurrentListId()).toBe(f.targetListId);
      expect(f.getCurrentPosition()).toBe('a0');
    });

    it('di chuyển thẻ sang cột khác thành công với Admin (200)', async () => {
      const f = await fixture('Admin');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { listId: f.targetListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.listId).toBe(f.targetListId);
    });

    it('accepts and persists the uppercase fractional key generated before a0', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, position: 'Zz' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.position).toBe('Zz');
      expect(f.getCurrentPosition()).toBe('Zz');
    });

    it('đổi vị trí thẻ trong cùng một cột bằng Fractional Indexing (nextKey: a0)', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.sourceListId, nextKey: 'a1' },
      });

      expect(response.statusCode).toBe(200);
      const json = response.json();
      expect(json.data.listId).toBe(f.sourceListId);
      // Key nằm trước 'a1' (giữa 'a0' và 'a1' là 'a0V')
      expect(json.data.position).toBe('a0V');
    });

    it('chèn thẻ vào giữa hai thẻ khác trong cùng cột (prevKey: a0, nextKey: a1)', async () => {
      const f = await fixture('Admin');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.sourceListId, prevKey: 'a0', nextKey: 'a1' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.position).toBe('a0V');
    });

    it('tự động cấp position a0 khi kéo vào cột rỗng không truyền prev/next', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.position).toBe('a0');
    });
  });

  describe('II. Kiểm soát phân quyền RBAC (Guard PBI-009)', () => {
    it('chặn Observer cố gắng kéo-thả di chuyển thẻ: trả về 403 Forbidden', async () => {
      const f = await fixture('Observer');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');
      // Đảm bảo không ghi DB
      expect(f.getCurrentListId()).toBe(f.sourceListId);
    });

    it('chặn người dùng chưa đăng nhập: trả về 401 Unauthorized', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        payload: { targetListId: f.targetListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(401);
      expect(response.json().error.message).toBe('Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    });

    it('chặn người dùng không phải thành viên của Board: trả về 403 Forbidden', async () => {
      const f = await fixture(null);
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');
    });
  });

  describe('III. Tính toàn vẹn dữ liệu & Ràng buộc kiến trúc (Edge Cases)', () => {
    it('chặn di chuyển thẻ sang một cột thuộc Board khác (Cross-board Move): trả về 400', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.foreignListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).toBe('Không thể di chuyển thẻ sang bảng khác.');
      expect(f.getCurrentListId()).toBe(f.sourceListId);
    });

    it('thất bại khi thẻ nguồn không tồn tại: trả về 404', async () => {
      const f = await fixture('Member');
      f.tx.resources.findCard = vi.fn(async () => null);

      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().error.message).toBe('Không tìm thấy thẻ.');
    });

    it('thất bại khi cột đích không tồn tại: trả về 404', async () => {
      const f = await fixture('Member');
      const missingListId = randomUUID();

      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: missingListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().error.message).toBe('Không tìm thấy danh sách đích.');
    });

    it('thất bại khi payload thiếu thông tin cột đích (Zod Validation): trả về 400', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: {},
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).toBe('targetListId hoặc listId là bắt buộc');
    });

    it('thất bại khi prevKey và nextKey bị trùng nhau (Zod Validation): trả về 400', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, prevKey: 'a0', nextKey: 'a0' },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).toBe('prevKey và nextKey không được trùng nhau');
    });

    it('thất bại khi prevKey >= nextKey: trả về 400', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, prevKey: 'a1', nextKey: 'a0' },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).toBe('prevKey phải nhỏ hơn nextKey');
    });

    it('thất bại khi param cardId không phải UUID hợp lệ: trả về 400', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: '/api/cards/invalid-uuid/move',
        headers: f.headers,
        payload: { targetListId: f.targetListId },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('từ chối các trường lạ trong body với 400', async () => {
      const f = await fixture('Member');
      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, unknownProp: 'hack' },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('bảo toàn dữ liệu và trả về 500 khi xảy ra lỗi hệ thống', async () => {
      const f = await fixture('Member');
      f.tx.moveCard = vi.fn(async () => {
        throw new Error('Database connection severed unexpectedly');
      });

      const response = await f.app.inject({
        method: 'PATCH',
        url: f.url,
        headers: f.headers,
        payload: { targetListId: f.targetListId, position: 'a0' },
      });

      expect(response.statusCode).toBe(500);
      expect(response.json().error.message).toBe('Đã xảy ra lỗi trong quá trình di chuyển thẻ. Vui lòng thử lại sau.');
    });
  });
});
