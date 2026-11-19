import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRoleReader } from '../src/authorization/contracts.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardRecord } from '../src/cards/card.contracts.js';
import { createCardService, type CardRepository, type CardTransaction } from '../src/cards/card.service.js';
import { createActivityMemoryRepository } from '../src/activities/activity.repository.js';
import { createActivityService } from '../src/activities/activity.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

interface SetupOptions {
  userName?: string;
}

async function setupIntegrationTest(options: SetupOptions = {}) {
  const { userName = 'Member User' } = options;
  const settings = { ...config(), accessTtl: 86400 };
  const user = fixtureUser(null);
  user.fullName = userName;

  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);

  let currentTime = new Date('2026-01-01T10:00:00Z');
  const now = () => currentTime;
  const session = await createTokens(settings, now).issue(user.id);

  const boardId = randomUUID();
  const listIdA = randomUUID();
  const listIdB = randomUUID();

  const activityRepo = createActivityMemoryRepository();
  activityRepo.users.set(user.id, { id: user.id, fullName: userName });
  activityRepo.lists.set(listIdA, { id: listIdA, title: 'Cần làm', boardId });
  activityRepo.lists.set(listIdB, { id: listIdB, title: 'Đang thực hiện', boardId });

  const boardRoleReader: BoardRoleReader = {
    findRole: async selector => ({ ...selector, role: 'Member' }),
  };

  const activityService = createActivityService(activityRepo, boardRoleReader, now);

  const cardStore = new Map<string, CardRecord<string>>();

  const tx: CardTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => ({ ...selector, role: 'Member' })),
    },
    resources: {
      findList: vi.fn(async id => {
        if (id === listIdA) return { id: listIdA, boardId };
        if (id === listIdB) return { id: listIdB, boardId };
        return null;
      }),
      findCard: vi.fn(async id => {
        const found = cardStore.get(id);
        return found ? { id: found.id, listId: found.listId } : null;
      }),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: cardStore.size, lastKey: null })),
    insertCard: vi.fn(async data => {
      const id = randomUUID();
      const rec: CardRecord<string> = {
        id,
        listId: data.listId,
        title: data.title,
        position: data.position,
        createdAt: now(),
        updatedAt: now(),
      };
      cardStore.set(id, rec);
      activityRepo.cards.set(id, { id, boardId, title: data.title, listId: data.listId });
      return rec;
    }),
    updateTitle: vi.fn(async (cardId, title) => {
      const found = cardStore.get(cardId)!;
      found.title = title;
      found.updatedAt = now();
      activityRepo.cards.set(cardId, { id: cardId, boardId, title, listId: found.listId });
      return found;
    }),
    moveCard: vi.fn(async input => {
      const found = cardStore.get(input.cardId)!;
      found.listId = input.listId;
      found.position = input.position;
      found.updatedAt = now();
      activityRepo.cards.set(input.cardId, { id: input.cardId, boardId, title: found.title, listId: input.listId });
      return found;
    }),
    updateDueDate: vi.fn(async (cardId, dueDate) => {
      const found = cardStore.get(cardId)!;
      found.dueDate = dueDate;
      found.updatedAt = now();
      return { ...found, listTitle: 'Cần làm' };
    }),
  };

  const cardRepository: CardRepository<string> = {
    transaction: async work => work(tx),
  };

  const allocator = createFractionalCardKeyAllocator();
  const cardService = createCardService(cardRepository, allocator);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    cardService,
    activityRepo,
    activityService,
    boardRoleReader,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  const headers = {
    authorization: `Bearer ${session.accessToken}`,
    'content-type': 'application/json',
  };

  return {
    app,
    user,
    boardId,
    listIdA,
    listIdB,
    headers,
    cardStore,
    activityRepo,
    activityService,
    advanceTime: (minutes: number) => {
      currentTime = new Date(currentTime.getTime() + minutes * 60000);
    },
  };
}

describe('[PBI-019] Tự động ghi nhận Activity Log qua API Thẻ (Route Hooks Integration)', () => {
  it('tự động ghi CARD_CREATED khi gọi API tạo thẻ (POST)', async () => {
    const ctx = await setupIntegrationTest({ userName: 'Admin User' });

    // 1. Tạo thẻ qua POST /api/boards/:boardId/lists/:listId/cards
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/lists/${ctx.listIdA}/cards`,
      headers: ctx.headers,
      payload: { title: 'Thiết kế giao diện Đăng nhập' },
    });

    expect(createRes.statusCode).toBe(201);
    const cardId = createRes.json().data.id;

    // 2. Kiểm tra nhật ký hoạt động qua GET /api/cards/:cardId/activities
    const logRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/cards/${cardId}/activities`,
      headers: ctx.headers,
    });

    expect(logRes.statusCode).toBe(200);
    const logs = logRes.json().data;
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      cardId,
      actorId: ctx.user.id,
      actorName: 'Admin User',
      type: 'CARD_CREATED',
      content: "Admin User đã tạo thẻ 'Thiết kế giao diện Đăng nhập'",
    });
  });

  it('tự động ghi CARD_RENAMED khi đổi tên thẻ (PATCH /api/cards/:id)', async () => {
    const ctx = await setupIntegrationTest({ userName: 'Member User' });

    // 1. Tạo thẻ trước
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/lists/${ctx.listIdA}/cards`,
      headers: ctx.headers,
      payload: { title: 'Thiết kế giao diện Đăng nhập' },
    });
    const cardId = createRes.json().data.id;

    ctx.advanceTime(15);

    // 2. Đổi tên thẻ qua PATCH /api/cards/:id
    const renameRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/cards/${cardId}`,
      headers: ctx.headers,
      payload: { title: 'Thiết kế UI đăng nhập' },
    });
    expect(renameRes.statusCode).toBe(200);

    // 3. Kiểm tra Activity Log
    const logRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/cards/${cardId}/activities`,
      headers: ctx.headers,
    });

    expect(logRes.statusCode).toBe(200);
    const logs = logRes.json().data;
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({
      type: 'CARD_RENAMED',
      content: "Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'",
    });
  });

  it('tự động ghi CARD_MOVED khi kéo thẻ sang danh sách khác (PATCH /api/cards/:id/move)', async () => {
    const ctx = await setupIntegrationTest({ userName: 'Member User' });

    // 1. Tạo thẻ trong List "Cần làm"
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/lists/${ctx.listIdA}/cards`,
      headers: ctx.headers,
      payload: { title: 'Thiết kế UI đăng nhập' },
    });
    const cardId = createRes.json().data.id;

    ctx.advanceTime(20);

    // 2. Kéo thẻ sang List "Đang thực hiện"
    const moveRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/cards/${cardId}/move`,
      headers: ctx.headers,
      payload: {
        targetListId: ctx.listIdB,
        prevKey: null,
        nextKey: null,
      },
    });
    expect(moveRes.statusCode).toBe(200);

    // 3. Kiểm tra Activity Log
    const logRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/cards/${cardId}/activities`,
      headers: ctx.headers,
    });

    expect(logRes.statusCode).toBe(200);
    const logs = logRes.json().data;
    expect(logs[0]).toMatchObject({
      type: 'CARD_MOVED',
      content: "Member User đã di chuyển thẻ 'Thiết kế UI đăng nhập' từ 'Cần làm' sang 'Đang thực hiện'",
    });
  });

  it('tự động ghi CARD_DUE_DATE_UPDATED khi đổi hạn chót (PATCH /api/cards/:id/due-date)', async () => {
    const ctx = await setupIntegrationTest({ userName: 'Member User' });

    // 1. Tạo thẻ
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/lists/${ctx.listIdA}/cards`,
      headers: ctx.headers,
      payload: { title: 'Thiết kế UI đăng nhập' },
    });
    const cardId = createRes.json().data.id;

    ctx.advanceTime(30);

    // 2. Đặt hạn chót là 31/12/2026
    const dueDateRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/cards/${cardId}/due-date`,
      headers: ctx.headers,
      payload: { dueDate: '2026-12-31T00:00:00.000Z' },
    });
    expect(dueDateRes.statusCode).toBe(200);

    // 3. Kiểm tra Activity Log
    const logRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/cards/${cardId}/activities`,
      headers: ctx.headers,
    });

    expect(logRes.statusCode).toBe(200);
    const logs = logRes.json().data;
    expect(logs[0]).toMatchObject({
      type: 'CARD_DUE_DATE_UPDATED',
      content: "Member User đã thay đổi hạn chót của thẻ 'Thiết kế UI đăng nhập' thành 31/12/2026",
    });
  });

  it('Scenario 6: Hiển thị đầy đủ Timeline theo thứ tự thời gian giảm dần (mới nhất ở trên cùng)', async () => {
    const ctx = await setupIntegrationTest({ userName: 'Member User' });

    // 1. Tạo thẻ
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/lists/${ctx.listIdA}/cards`,
      headers: ctx.headers,
      payload: { title: 'Thiết kế giao diện Đăng nhập' },
    });
    const cardId = createRes.json().data.id;

    // 2. Đổi tên thẻ
    ctx.advanceTime(15);
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/cards/${cardId}`,
      headers: ctx.headers,
      payload: { title: 'Thiết kế UI đăng nhập' },
    });

    // 3. Di chuyển thẻ
    ctx.advanceTime(5);
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/cards/${cardId}/move`,
      headers: ctx.headers,
      payload: { targetListId: ctx.listIdB, prevKey: null, nextKey: null },
    });

    // 4. Cập nhật hạn chót
    ctx.advanceTime(10);
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/cards/${cardId}/due-date`,
      headers: ctx.headers,
      payload: { dueDate: '2026-12-31T00:00:00.000Z' },
    });

    // 5. Mở Modal chi tiết thẻ -> kiểm tra danh sách nhật ký
    const logRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/cards/${cardId}/activities`,
      headers: ctx.headers,
    });

    expect(logRes.statusCode).toBe(200);
    const logs = logRes.json().data;
    expect(logs).toHaveLength(4);

    // Mới nhất ở vị trí [0]
    expect(logs[0].type).toBe('CARD_DUE_DATE_UPDATED');
    expect(logs[1].type).toBe('CARD_MOVED');
    expect(logs[2].type).toBe('CARD_RENAMED');
    expect(logs[3].type).toBe('CARD_CREATED');
  });
});
