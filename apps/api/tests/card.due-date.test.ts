import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardRecord } from '../src/cards/card.contracts.js';
import { cardRoutes } from '../src/cards/card.routes.js';
import {
  createCardService,
  isCardOverdue,
  type CardRepository,
  type CardTransaction,
} from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

interface DueDateTestContextOptions {
  role?: BoardRole | null;
  listTitle?: string;
  initialDueDate?: Date | null;
}

async function createDueDateContext(options: DueDateTestContextOptions = {}) {
  const { role = 'Member', listTitle = 'Đang thực hiện', initialDueDate = null } = options;
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-11-03T12:00:00Z');
  const session = await createTokens(settings, now).issue(user.id);

  const boardId = randomUUID();
  const listId = randomUUID();
  const cardId = randomUUID();

  const cardRecord: CardRecord<string> = {
    id: cardId,
    listId,
    title: 'Thiết kế giao diện Đăng nhập',
    position: 'a0',
    dueDate: initialDueDate,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  };

  const tx: CardTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => {
        if (role === null) return null;
        return { ...selector, role };
      }),
    },
    resources: {
      findList: vi.fn(async id => (id === listId ? { id: listId, boardId, title: listTitle } : null)),
      findCard: vi.fn(async id => (id === cardId ? { id: cardId, listId } : null)),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: 1, lastKey: 'a0' })),
    insertCard: vi.fn(async () => cardRecord),
    updateDueDate: vi.fn(async (cId: string, dueDate: Date | null) => {
      cardRecord.dueDate = dueDate;
      cardRecord.updatedAt = now();
      return cardRecord;
    }),
  };

  const repository: CardRepository<string> = {
    transaction: async work => work(tx),
  };

  const allocator = createFractionalCardKeyAllocator();
  const service = createCardService(repository, allocator);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  app.register(cardRoutes, { service });
  await app.ready();

  const headers = { authorization: `Bearer ${session.accessToken}` };

  return {
    app,
    user,
    session,
    boardId,
    listId,
    cardId,
    cardRecord,
    tx,
    repository,
    service,
    headers,
  };
}

describe('PBI-017: Đặt Hạn chót (Due Date) cho thẻ', () => {
  describe('Kịch bản BDD theo đặc tả docs/features/due_date.feature', () => {
    it('Scenario 1: Đặt hạn chót cho thẻ "Thiết kế giao diện Đăng nhập"', async () => {
      const ctx = await createDueDateContext({ listTitle: 'Đang thực hiện' });

      const dueDateIso = '2026-12-30T17:00:00.000Z';
      const result = await ctx.service.updateDueDate(
        { userId: ctx.user.id },
        ctx.cardId,
        dueDateIso,
      );

      expect(result.id).toBe(ctx.cardId);
      expect(result.dueDate).toEqual(new Date(dueDateIso));
      expect(result.isOverdue).toBe(false); // Thời điểm này còn ở tương lai
    });

    it('Scenario 2: Thay đổi hạn chót của thẻ sang ngày giờ mới', async () => {
      const ctx = await createDueDateContext({
        initialDueDate: new Date('2026-12-30T17:00:00.000Z'),
      });

      const updatedDueDateIso = '2026-12-31T10:00:00.000Z';
      const result = await ctx.service.updateDueDate(
        { userId: ctx.user.id },
        ctx.cardId,
        updatedDueDateIso,
      );

      expect(result.id).toBe(ctx.cardId);
      expect(result.dueDate).toEqual(new Date(updatedDueDateIso));
    });

    it('Scenario 3: Xóa hạn chót khỏi thẻ khi truyền null', async () => {
      const ctx = await createDueDateContext({
        initialDueDate: new Date('2026-12-31T10:00:00.000Z'),
      });

      const result = await ctx.service.updateDueDate(
        { userId: ctx.user.id },
        ctx.cardId,
        null,
      );

      expect(result.id).toBe(ctx.cardId);
      expect(result.dueDate).toBeNull();
    });

    it('Scenario 4: Thẻ quá hạn hiển thị cờ isOverdue khi nằm trong cột "Đang thực hiện"', async () => {
      // Hạn chót là ngày hôm qua (so với thời điểm hiện tại)
      const pastDueDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const ctx = await createDueDateContext({ listTitle: 'Đang thực hiện' });

      const result = await ctx.service.updateDueDate(
        { userId: ctx.user.id },
        ctx.cardId,
        pastDueDate,
      );

      expect(result.id).toBe(ctx.cardId);
      expect(result.isOverdue).toBe(true);
    });

    it('Scenario 5: Thẻ đã hoàn thành (trong cột Done) không hiển thị màu cảnh báo dù quá hạn', async () => {
      const pastDueDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const ctx = await createDueDateContext({ listTitle: 'Done' });

      const result = await ctx.service.updateDueDate(
        { userId: ctx.user.id },
        ctx.cardId,
        pastDueDate,
      );

      expect(result.isOverdue).toBe(false);
    });

    it('Scenario 5 (biến thể tiếng Việt): Thẻ trong cột "Hoàn thành" không hiển thị màu cảnh báo dù quá hạn', async () => {
      const pastDueDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const ctx = await createDueDateContext({ listTitle: 'Hoàn thành' });

      const result = await ctx.service.updateDueDate(
        { userId: ctx.user.id },
        ctx.cardId,
        pastDueDate,
      );

      expect(result.isOverdue).toBe(false);
    });
  });

  describe('Đặc tả Helper isCardOverdue', () => {
    const fixedNow = new Date('2026-11-03T12:00:00Z');
    const yesterday = new Date('2026-11-02T12:00:00Z');
    const tomorrow = new Date('2026-11-04T12:00:00Z');

    it('trả về true khi dueDate ở quá khứ và cột không phải Done', () => {
      expect(isCardOverdue(yesterday, 'In Progress', fixedNow)).toBe(true);
      expect(isCardOverdue(yesterday.toISOString(), 'To Do', fixedNow)).toBe(true);
    });

    it('trả về false khi thẻ ở cột Done hoặc Hoàn thành', () => {
      expect(isCardOverdue(yesterday, 'Done', fixedNow)).toBe(false);
      expect(isCardOverdue(yesterday, 'done', fixedNow)).toBe(false);
      expect(isCardOverdue(yesterday, 'Hoàn thành', fixedNow)).toBe(false);
      expect(isCardOverdue(yesterday, 'hoàn thành', fixedNow)).toBe(false);
    });

    it('trả về false khi dueDate ở tương lai', () => {
      expect(isCardOverdue(tomorrow, 'In Progress', fixedNow)).toBe(false);
    });

    it('trả về false khi không có dueDate hoặc null', () => {
      expect(isCardOverdue(null, 'In Progress', fixedNow)).toBe(false);
      expect(isCardOverdue(undefined, 'In Progress', fixedNow)).toBe(false);
    });
  });

  describe('HTTP Route: PATCH /api/cards/:id/due-date', () => {
    it('[PBI-027] giữ chính xác millisecond cuối ngày khi kéo vào Today (repository mock)', async () => {
      const ctx = await createDueDateContext();
      // 23:59:59.999 ở Asia/Ho_Chi_Minh, gửi dưới dạng UTC.
      const dueDate = '2026-11-13T16:59:59.999Z';
      const response = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/cards/${ctx.cardId}/due-date`,
        headers: ctx.headers,
        payload: { dueDate },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().data.dueDate).toBe(dueDate);
      expect(ctx.tx.updateDueDate).toHaveBeenCalledWith(ctx.cardId, new Date(dueDate));
      expect(ctx.cardRecord.dueDate?.toISOString()).toBe(dueDate);
    });

    it('cập nhật dueDate thành công qua HTTP trả về 200 và DTO', async () => {
      const ctx = await createDueDateContext({ listTitle: 'In Progress' });
      const dueDateIso = '2026-12-30T17:00:00.000Z';

      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/cards/${ctx.cardId}/due-date`,
        headers: ctx.headers,
        payload: { dueDate: dueDateIso },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toMatchObject({
        id: ctx.cardId,
        dueDate: dueDateIso,
        isOverdue: false,
      });
    });

    it('xóa dueDate thành công khi gửi { dueDate: null } trả về 200', async () => {
      const ctx = await createDueDateContext({
        initialDueDate: new Date('2026-12-30T17:00:00.000Z'),
      });

      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/cards/${ctx.cardId}/due-date`,
        headers: ctx.headers,
        payload: { dueDate: null },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.dueDate).toBeNull();
      expect(json.data.isOverdue).toBe(false);
    });

    it('từ chối định dạng ngày giờ không hợp lệ với 400', async () => {
      const ctx = await createDueDateContext();

      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/cards/${ctx.cardId}/due-date`,
        headers: ctx.headers,
        payload: { dueDate: 'invalid-date-format' },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Định dạng ngày giờ không hợp lệ',
        },
      });
    });

    it('từ chối yêu cầu không có token với 401', async () => {
      const ctx = await createDueDateContext();

      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/cards/${ctx.cardId}/due-date`,
        payload: { dueDate: '2026-12-30T17:00:00.000Z' },
      });

      expect(res.statusCode).toBe(401);
    });

    it('từ chối vai trò Observer sửa hạn chót với 403', async () => {
      const ctx = await createDueDateContext({ role: 'Observer' });

      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/cards/${ctx.cardId}/due-date`,
        headers: ctx.headers,
        payload: { dueDate: '2026-12-30T17:00:00.000Z' },
      });

      expect(res.statusCode).toBe(403);
    });

    it('trả về 404 khi thẻ không tồn tại', async () => {
      const ctx = await createDueDateContext();
      const nonExistentCardId = randomUUID();

      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/cards/${nonExistentCardId}/due-date`,
        headers: ctx.headers,
        payload: { dueDate: '2026-12-30T17:00:00.000Z' },
      });

      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({
        error: {
          code: 'CARD_NOT_FOUND',
        },
      });
    });
  });
});
