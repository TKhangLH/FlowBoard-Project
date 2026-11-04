import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import {
  calculateProgress,
  ChecklistError,
  type ChecklistDto,
  type ChecklistItemDto,
  type ChecklistRepository,
} from '../src/checklists/checklist.contracts.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

interface FixtureOptions {
  userRole?: 'Admin' | 'Member' | 'Observer' | null;
}

async function createFixture(options: FixtureOptions = { userRole: 'Member' }) {
  const settings = config();
  const caller = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(caller.id, caller);
  const now = () => new Date('2026-11-04T00:00:00Z');
  const session = await createTokens(settings, now).issue(caller.id);

  const boardId = randomUUID();
  const cardId = randomUUID();

  // In-memory data store for the test fixture
  const checklistsMap = new Map<string, { id: string; cardId: string; title: string; position: number; createdAt: string; updatedAt: string }>();
  const itemsMap = new Map<string, ChecklistItemDto>();

  const repo: ChecklistRepository = {
    getCardChecklists: vi.fn(async (targetCardId, _callerId) => {
      if (targetCardId !== cardId) {
        throw new ChecklistError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      if (options.userRole === null) {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const cardChecklists = Array.from(checklistsMap.values())
        .filter(c => c.cardId === targetCardId)
        .sort((a, b) => a.position - b.position);

      let cardTotalItems = 0;
      let cardCompletedItems = 0;

      const checklists: ChecklistDto[] = cardChecklists.map(c => {
        const items = Array.from(itemsMap.values())
          .filter(i => i.checklistId === c.id)
          .sort((a, b) => a.position - b.position);

        const totalItems = items.length;
        const completedItems = items.filter(i => i.isCompleted).length;
        const progressPercentage = calculateProgress(totalItems, completedItems);

        cardTotalItems += totalItems;
        cardCompletedItems += completedItems;

        return {
          id: c.id,
          cardId: c.cardId,
          title: c.title,
          position: c.position,
          totalItems,
          completedItems,
          progressPercentage,
          items,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        };
      });

      return {
        cardId: targetCardId,
        summary: {
          totalChecklists: checklists.length,
          totalItems: cardTotalItems,
          completedItems: cardCompletedItems,
          progressPercentage: calculateProgress(cardTotalItems, cardCompletedItems),
        },
        checklists,
      };
    }),

    createChecklist: vi.fn(async (targetCardId, title, _callerId) => {
      if (targetCardId !== cardId) {
        throw new ChecklistError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      if (options.userRole === null || options.userRole === 'Observer') {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const id = randomUUID();
      const pos = checklistsMap.size;
      const ck = {
        id,
        cardId: targetCardId,
        title,
        position: pos,
        createdAt: now().toISOString(),
        updatedAt: now().toISOString(),
      };
      checklistsMap.set(id, ck);

      return {
        ...ck,
        totalItems: 0,
        completedItems: 0,
        progressPercentage: 0,
        items: [],
      };
    }),

    updateChecklist: vi.fn(async (checklistId, title, _callerId) => {
      const ck = checklistsMap.get(checklistId);
      if (!ck) {
        throw new ChecklistError(404, 'CHECKLIST_NOT_FOUND', 'Không tìm thấy danh sách kiểm tra.');
      }
      if (options.userRole === null || options.userRole === 'Observer') {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      ck.title = title;
      ck.updatedAt = now().toISOString();

      const items = Array.from(itemsMap.values())
        .filter(i => i.checklistId === checklistId)
        .sort((a, b) => a.position - b.position);

      const totalItems = items.length;
      const completedItems = items.filter(i => i.isCompleted).length;

      return {
        ...ck,
        totalItems,
        completedItems,
        progressPercentage: calculateProgress(totalItems, completedItems),
        items,
      };
    }),

    deleteChecklist: vi.fn(async (checklistId, _callerId) => {
      const ck = checklistsMap.get(checklistId);
      if (!ck) {
        throw new ChecklistError(404, 'CHECKLIST_NOT_FOUND', 'Không tìm thấy danh sách kiểm tra.');
      }
      if (options.userRole === null || options.userRole === 'Observer') {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      // Cascade delete items
      for (const [id, item] of itemsMap.entries()) {
        if (item.checklistId === checklistId) {
          itemsMap.delete(id);
        }
      }
      checklistsMap.delete(checklistId);
    }),

    createChecklistItem: vi.fn(async (checklistId, content, _callerId) => {
      const ck = checklistsMap.get(checklistId);
      if (!ck) {
        throw new ChecklistError(404, 'CHECKLIST_NOT_FOUND', 'Không tìm thấy danh sách kiểm tra.');
      }
      if (options.userRole === null || options.userRole === 'Observer') {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const id = randomUUID();
      const existingItems = Array.from(itemsMap.values()).filter(i => i.checklistId === checklistId);
      const item: ChecklistItemDto = {
        id,
        checklistId,
        content,
        isCompleted: false,
        position: existingItems.length,
        createdAt: now().toISOString(),
        updatedAt: now().toISOString(),
      };
      itemsMap.set(id, item);

      const allItems = [...existingItems, item];
      const totalItems = allItems.length;
      const completedItems = allItems.filter(i => i.isCompleted).length;

      return {
        item,
        checklistSummary: {
          totalItems,
          completedItems,
          progressPercentage: calculateProgress(totalItems, completedItems),
        },
      };
    }),

    updateChecklistItem: vi.fn(async (itemId, data, _callerId) => {
      const item = itemsMap.get(itemId);
      if (!item) {
        throw new ChecklistError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Không tìm thấy mục kiểm tra.');
      }
      if (options.userRole === null || options.userRole === 'Observer') {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      if (data.isCompleted !== undefined) {
        item.isCompleted = data.isCompleted;
      }
      if (data.content !== undefined) {
        item.content = data.content;
      }
      item.updatedAt = now().toISOString();

      const items = Array.from(itemsMap.values()).filter(i => i.checklistId === item.checklistId);
      const totalItems = items.length;
      const completedItems = items.filter(i => i.isCompleted).length;

      return {
        item,
        checklistSummary: {
          totalItems,
          completedItems,
          progressPercentage: calculateProgress(totalItems, completedItems),
        },
      };
    }),

    deleteChecklistItem: vi.fn(async (itemId, _callerId) => {
      const item = itemsMap.get(itemId);
      if (!item) {
        throw new ChecklistError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Không tìm thấy mục kiểm tra.');
      }
      if (options.userRole === null || options.userRole === 'Observer') {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const checklistId = item.checklistId;
      itemsMap.delete(itemId);

      const items = Array.from(itemsMap.values()).filter(i => i.checklistId === checklistId);
      const totalItems = items.length;
      const completedItems = items.filter(i => i.isCompleted).length;

      return {
        totalItems,
        completedItems,
        progressPercentage: calculateProgress(totalItems, completedItems),
      };
    }),
  };

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    checklistRepo: repo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  return {
    app,
    token: session.accessToken,
    boardId,
    cardId,
    repo,
    checklistsMap,
    itemsMap,
  };
}

describe('[PBI-015] Quản lý Danh sách kiểm tra (Checklist) trong thẻ', () => {
  describe('0. Helper calculateProgress', () => {
    it('tính toán chính xác phần trăm tiến độ và xử lý an toàn khi 0 mục', () => {
      expect(calculateProgress(0, 0)).toBe(0);
      expect(calculateProgress(4, 2)).toBe(50);
      expect(calculateProgress(3, 1)).toBe(33);
      expect(calculateProgress(4, 4)).toBe(100);
      expect(calculateProgress(-1, 0)).toBe(0);
    });
  });

  describe('I. Kịch bản BDD Gherkin cốt lõi', () => {
    it('Scenario: Tạo một Checklist mới trong thẻ (201 Created, tiến độ 0%)', async () => {
      const { app, token, cardId } = await createFixture();

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Thiết kế UI' },
      });

      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.data.cardId).toBe(cardId);
      expect(body.data.title).toBe('Thiết kế UI');
      expect(body.data.progressPercentage).toBe(0);
      expect(body.data.totalItems).toBe(0);
      expect(body.data.completedItems).toBe(0);
      expect(body.data.items).toEqual([]);
    });

    it('Scenario: Thêm các mục vào Checklist (201 Created, tổng 2 mục chưa hoàn thành)', async () => {
      const { app, token, cardId } = await createFixture();

      // 1. Tạo checklist
      const ckRes = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Thiết kế UI' },
      });
      const checklistId = ckRes.json().data.id;

      // 2. Thêm mục 1: "Vẽ wireframe"
      const item1Res = await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Vẽ wireframe' },
      });
      expect(item1Res.statusCode).toBe(201);
      expect(item1Res.json().data.item.content).toBe('Vẽ wireframe');
      expect(item1Res.json().data.item.isCompleted).toBe(false);
      expect(item1Res.json().data.checklistSummary.totalItems).toBe(1);

      // 3. Thêm mục 2: "Tạo mockup"
      const item2Res = await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Tạo mockup' },
      });
      expect(item2Res.statusCode).toBe(201);
      expect(item2Res.json().data.item.content).toBe('Tạo mockup');
      expect(item2Res.json().data.item.isCompleted).toBe(false);
      expect(item2Res.json().data.checklistSummary.totalItems).toBe(2);
    });

    it('Scenario: Tích chọn hoàn thành một mục trong Checklist (200 OK, isCompleted = true, tiến độ 50%)', async () => {
      const { app, token, cardId } = await createFixture();

      const ckRes = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Thiết kế UI' },
      });
      const checklistId = ckRes.json().data.id;

      const item1 = (await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Vẽ wireframe' },
      })).json().data.item;

      await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Tạo mockup' },
      });

      // Tích chọn mục "Vẽ wireframe"
      const updateRes = await app.inject({
        method: 'PATCH',
        url: `/api/checklist-items/${item1.id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isCompleted: true },
      });

      expect(updateRes.statusCode).toBe(200);
      const body = updateRes.json();
      expect(body.data.item.isCompleted).toBe(true);
      expect(body.data.checklistSummary.progressPercentage).toBe(50);
      expect(body.data.checklistSummary.completedItems).toBe(1);
      expect(body.data.checklistSummary.totalItems).toBe(2);
    });

    it('Scenario: Bỏ tích chọn một mục trong Checklist (200 OK, isCompleted = false, tiến độ giảm về 0%)', async () => {
      const { app, token, cardId } = await createFixture();

      const ckRes = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Thiết kế UI' },
      });
      const checklistId = ckRes.json().data.id;

      const item1 = (await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Vẽ wireframe' },
      })).json().data.item;

      // Tick completed
      await app.inject({
        method: 'PATCH',
        url: `/api/checklist-items/${item1.id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isCompleted: true },
      });

      // Bỏ tích (uncheck)
      const uncheckRes = await app.inject({
        method: 'PATCH',
        url: `/api/checklist-items/${item1.id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isCompleted: false },
      });

      expect(uncheckRes.statusCode).toBe(200);
      const body = uncheckRes.json();
      expect(body.data.item.isCompleted).toBe(false);
      expect(body.data.checklistSummary.progressPercentage).toBe(0);
      expect(body.data.checklistSummary.completedItems).toBe(0);
    });

    it('Scenario: Thanh tiến độ hiển thị đúng phần trăm hoàn thành (4 mục, 2 mục tick = 50%)', async () => {
      const { app, token, cardId } = await createFixture();

      const ckRes = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Thiết kế UI' },
      });
      const checklistId = ckRes.json().data.id;

      const items = [];
      for (let i = 1; i <= 4; i++) {
        const item = (await app.inject({
          method: 'POST',
          url: `/api/checklists/${checklistId}/items`,
          headers: { authorization: `Bearer ${token}` },
          payload: { content: `Mục ${i}` },
        })).json().data.item;
        items.push(item);
      }

      // Tick 2 mục
      await app.inject({
        method: 'PATCH',
        url: `/api/checklist-items/${items[0].id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isCompleted: true },
      });
      const lastUpdate = await app.inject({
        method: 'PATCH',
        url: `/api/checklist-items/${items[1].id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isCompleted: true },
      });

      expect(lastUpdate.json().data.checklistSummary.progressPercentage).toBe(50);
      expect(lastUpdate.json().data.checklistSummary.completedItems).toBe(2);
      expect(lastUpdate.json().data.checklistSummary.totalItems).toBe(4);
    });

    it('Scenario: Tạo nhiều Checklist trong một thẻ (GET trả về đủ 2 Checklist độc lập)', async () => {
      const { app, token, cardId } = await createFixture();

      // 1. Tạo "Thiết kế UI"
      await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Thiết kế UI' },
      });

      // 2. Tạo "Phát triển Backend"
      await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Phát triển Backend' },
      });

      // 3. Lấy toàn bộ checklists
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(getRes.statusCode).toBe(200);
      const body = getRes.json();
      expect(body.data.checklists).toHaveLength(2);
      const titles = body.data.checklists.map((c: ChecklistDto) => c.title);
      expect(titles).toEqual(['Thiết kế UI', 'Phát triển Backend']);
      expect(body.data.summary.totalChecklists).toBe(2);
    });

    it('Scenario: Observer cố tình tick hoàn thành mục bị từ chối (403 Forbidden)', async () => {
      const { app, token, itemsMap } = await createFixture({ userRole: 'Observer' });
      const itemId = randomUUID();
      itemsMap.set(itemId, {
        id: itemId,
        checklistId: randomUUID(),
        content: 'Vẽ wireframe',
        isCompleted: false,
        position: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const response = await app.inject({
        method: 'PATCH',
        url: `/api/checklist-items/${itemId}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isCompleted: true },
      });

      expect(response.statusCode).toBe(403);
      const body = response.json();
      expect(body.error?.code ?? body.code).toBe('FORBIDDEN');
      expect(body.error?.message ?? body.message).toBe('Không đủ quyền thực hiện thao tác.');
    });

    it('Scenario: Xóa Checklist tự động xóa các mục con (Cascade)', async () => {
      const { app, token, cardId, checklistsMap, itemsMap } = await createFixture();

      const ckRes = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Thiết kế UI' },
      });
      const checklistId = ckRes.json().data.id;

      await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Mục 1' },
      });
      await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Mục 2' },
      });

      expect(checklistsMap.has(checklistId)).toBe(true);
      expect(itemsMap.size).toBe(2);

      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/checklists/${checklistId}`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(delRes.statusCode).toBe(200);
      expect(delRes.json().data.success).toBe(true);
      expect(checklistsMap.has(checklistId)).toBe(false);
      expect(itemsMap.size).toBe(0);
    });
  });

  describe('II. Phân quyền (RBAC) & Tình huống biên mở rộng', () => {
    it('cho phép đổi tên Checklist (PATCH /api/checklists/:id)', async () => {
      const { app, token, cardId } = await createFixture();

      const ckRes = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Tên cũ' },
      });
      const checklistId = ckRes.json().data.id;

      const renameRes = await app.inject({
        method: 'PATCH',
        url: `/api/checklists/${checklistId}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Tên mới đã cập nhật' },
      });

      expect(renameRes.statusCode).toBe(200);
      expect(renameRes.json().data.title).toBe('Tên mới đã cập nhật');
    });

    it('cho phép xóa một mục con và tính lại thanh tiến độ (DELETE /api/checklist-items/:id)', async () => {
      const { app, token, cardId } = await createFixture();

      const ckRes = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Testing' },
      });
      const checklistId = ckRes.json().data.id;

      const it1 = (await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Item 1' },
      })).json().data.item;

      const it2 = (await app.inject({
        method: 'POST',
        url: `/api/checklists/${checklistId}/items`,
        headers: { authorization: `Bearer ${token}` },
        payload: { content: 'Item 2' },
      })).json().data.item;

      // Check item 1
      await app.inject({
        method: 'PATCH',
        url: `/api/checklist-items/${it1.id}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isCompleted: true },
      });

      // Xóa item 2 -> chỉ còn item 1 đã check -> 1/1 = 100%
      const delItemRes = await app.inject({
        method: 'DELETE',
        url: `/api/checklist-items/${it2.id}`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(delItemRes.statusCode).toBe(200);
      expect(delItemRes.json().data.totalItems).toBe(1);
      expect(delItemRes.json().data.completedItems).toBe(1);
      expect(delItemRes.json().data.progressPercentage).toBe(100);
    });

    it('chặn người dùng chưa đăng nhập (401 Unauthorized)', async () => {
      const { app, cardId } = await createFixture();

      const res = await app.inject({
        method: 'GET',
        url: `/api/cards/${cardId}/checklists`,
      });
      expect(res.statusCode).toBe(401);
    });

    it('chặn người ngoài Board xem checklist (403 Forbidden)', async () => {
      const { app, token, cardId } = await createFixture({ userRole: null });

      const res = await app.inject({
        method: 'GET',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it('chặn Observer tạo checklist mới (403 Forbidden)', async () => {
      const { app, token, cardId } = await createFixture({ userRole: 'Observer' });

      const res = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'New Checklist' },
      });
      expect(res.statusCode).toBe(403);
    });

    it('trả về 400 validation error khi tiêu đề rỗng', async () => {
      const { app, token, cardId } = await createFixture();

      const res = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: '   ' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('trả về 404 khi thẻ không tồn tại', async () => {
      const { app, token } = await createFixture();

      const res = await app.inject({
        method: 'POST',
        url: `/api/cards/${randomUUID()}/checklists`,
        headers: { authorization: `Bearer ${token}` },
        payload: { title: 'Test' },
      });
      expect(res.statusCode).toBe(404);
    });
  });
});
