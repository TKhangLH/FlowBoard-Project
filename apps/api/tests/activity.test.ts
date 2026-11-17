import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole, BoardRoleReader } from '../src/authorization/contracts.js';
import { createActivityMemoryRepository } from '../src/activities/activity.repository.js';
import { createActivityService } from '../src/activities/activity.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

interface ActivityTestContextOptions {
  role?: BoardRole | null;
  userName?: string;
}

async function createActivityContext(options: ActivityTestContextOptions = {}) {
  const { role = 'Member', userName = 'Member User' } = options;
  const settings = config();
  const user = fixtureUser(null);
  user.fullName = userName;
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);

  const now = () => new Date('2026-01-01T12:00:00Z');
  const session = await createTokens(settings, now).issue(user.id);

  const boardId = randomUUID();
  const cardId = randomUUID();
  const cardTitle = 'Thiết kế UI đăng nhập';

  const activityRepo = createActivityMemoryRepository();
  activityRepo.cards.set(cardId, { id: cardId, boardId, title: cardTitle });
  activityRepo.users.set(user.id, { id: user.id, fullName: userName });

  const boardRoleReader: BoardRoleReader = {
    findRole: async selector => {
      if (role === null) return null;
      return { ...selector, role };
    },
  };

  const activityService = createActivityService(activityRepo, boardRoleReader);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    activityRepo,
    activityService,
    boardRoleReader,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  const headers = { authorization: `Bearer ${session.accessToken}` };

  return {
    app,
    user,
    session,
    boardId,
    cardId,
    cardTitle,
    activityRepo,
    activityService,
    headers,
  };
}

describe('PBI-019: Lưu và hiển thị Nhật ký hoạt động (Activity Log) của thẻ', () => {
  describe('Kịch bản BDD theo đặc tả docs/features/activity_log.feature', () => {
    it("Scenario 1: Ghi nhận hoạt động khi thẻ được tạo mới", async () => {
      const ctx = await createActivityContext({ userName: 'Admin User', role: 'Admin' });

      // Given Người dùng "Admin User" tạo thẻ "Thiết kế giao diện Đăng nhập"
      await ctx.activityService.logCardCreated(
        ctx.cardId,
        ctx.user.id,
        'Admin User',
        'Thiết kế giao diện Đăng nhập',
        new Date('2026-01-01T10:00:00Z'),
      );

      // When Người dùng xem nhật ký hoạt động qua API
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      // Then Hệ thống ghi nhận hoạt động: "Admin User đã tạo thẻ 'Thiết kế giao diện Đăng nhập'"
      // And Hoạt động này hiển thị trong Nhật ký hoạt động của thẻ
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toHaveLength(1);
      expect(json.data[0]).toMatchObject({
        cardId: ctx.cardId,
        actorId: ctx.user.id,
        actorName: 'Admin User',
        type: 'CARD_CREATED',
        content: "Admin User đã tạo thẻ 'Thiết kế giao diện Đăng nhập'",
      });
    });

    it("Scenario 2: Ghi nhận hoạt động khi thẻ được đổi tên", async () => {
      const ctx = await createActivityContext({ userName: 'Member User', role: 'Member' });

      // Given Thẻ "Thiết kế giao diện Đăng nhập" đã tồn tại
      // And Người dùng "Member User" đổi tên thẻ thành "Thiết kế UI đăng nhập"
      await ctx.activityService.logCardRenamed(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế giao diện Đăng nhập',
        'Thiết kế UI đăng nhập',
        new Date('2026-01-01T10:15:00Z'),
      );

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      // Then Hệ thống ghi nhận hoạt động: "Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'"
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toHaveLength(1);
      expect(json.data[0]).toMatchObject({
        actorName: 'Member User',
        type: 'CARD_RENAMED',
        content: "Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'",
      });
    });

    it("Scenario 3: Ghi nhận hoạt động khi thẻ được kéo sang List khác", async () => {
      const ctx = await createActivityContext({ userName: 'Member User', role: 'Member' });

      // Given Thẻ "Thiết kế UI đăng nhập" nằm trong List "Cần làm"
      // And Người dùng "Member User" kéo thẻ "Thiết kế UI đăng nhập" sang List "Đang thực hiện"
      await ctx.activityService.logCardMoved(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế UI đăng nhập',
        'Cần làm',
        'Đang thực hiện',
        new Date('2026-01-01T10:20:00Z'),
      );

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      // Then Hệ thống ghi nhận hoạt động: "Member User đã di chuyển thẻ 'Thiết kế UI đăng nhập' từ 'Cần làm' sang 'Đang thực hiện'"
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toHaveLength(1);
      expect(json.data[0]).toMatchObject({
        actorName: 'Member User',
        type: 'CARD_MOVED',
        content: "Member User đã di chuyển thẻ 'Thiết kế UI đăng nhập' từ 'Cần làm' sang 'Đang thực hiện'",
      });
    });

    it("Scenario 4: Ghi nhận hoạt động khi mô tả thẻ được thay đổi", async () => {
      const ctx = await createActivityContext({ userName: 'Member User', role: 'Member' });

      // Given Thẻ "Thiết kế UI đăng nhập" có mô tả cũ là "Chưa có mô tả"
      // And Người dùng "Member User" cập nhật mô tả thẻ thành "Mô tả mới về tính năng đăng nhập"
      await ctx.activityService.logCardDescriptionUpdated(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế UI đăng nhập',
        new Date('2026-01-01T10:25:00Z'),
      );

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      // Then Hệ thống ghi nhận hoạt động: "Member User đã cập nhật mô tả của thẻ 'Thiết kế UI đăng nhập'"
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toHaveLength(1);
      expect(json.data[0]).toMatchObject({
        actorName: 'Member User',
        type: 'CARD_DESCRIPTION_UPDATED',
        content: "Member User đã cập nhật mô tả của thẻ 'Thiết kế UI đăng nhập'",
      });
    });

    it("Scenario 5: Ghi nhận hoạt động khi hạn chót thẻ được thay đổi", async () => {
      const ctx = await createActivityContext({ userName: 'Member User', role: 'Member' });

      // Given Thẻ "Thiết kế UI đăng nhập" có hạn chót cũ là "30/12/2026"
      // And Người dùng "Member User" thay đổi hạn chót thành "31/12/2026"
      await ctx.activityService.logCardDueDateUpdated(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế UI đăng nhập',
        '31/12/2026',
        new Date('2026-01-01T10:30:00Z'),
      );

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      // Then Hệ thống ghi nhận hoạt động: "Member User đã thay đổi hạn chót của thẻ 'Thiết kế UI đăng nhập' thành 31/12/2026"
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toHaveLength(1);
      expect(json.data[0]).toMatchObject({
        actorName: 'Member User',
        type: 'CARD_DUE_DATE_UPDATED',
        content: "Member User đã thay đổi hạn chót của thẻ 'Thiết kế UI đăng nhập' thành 31/12/2026",
      });
    });

    it("Scenario 6: Hiển thị Nhật ký hoạt động trong Modal thẻ theo thứ tự thời gian mới nhất", async () => {
      const ctx = await createActivityContext({ userName: 'Admin User', role: 'Admin' });

      // Given Các hoạt động sau đã được ghi nhận cho thẻ này (thời gian giảm dần):
      await ctx.activityService.logCardCreated(
        ctx.cardId,
        ctx.user.id,
        'Admin User',
        'Thiết kế giao diện Đăng nhập',
        new Date('2026-01-01T10:00:00Z'),
      );
      await ctx.activityService.logCardRenamed(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế giao diện Đăng nhập',
        'Thiết kế UI đăng nhập',
        new Date('2026-01-01T10:15:00Z'),
      );
      await ctx.activityService.logCardMoved(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế UI đăng nhập',
        'Cần làm',
        'Đang thực hiện',
        new Date('2026-01-01T10:20:00Z'),
      );
      await ctx.activityService.logCardDescriptionUpdated(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế UI đăng nhập',
        new Date('2026-01-01T10:25:00Z'),
      );
      await ctx.activityService.logCardDueDateUpdated(
        ctx.cardId,
        ctx.user.id,
        'Member User',
        'Thiết kế UI đăng nhập',
        '31/12/2026',
        new Date('2026-01-01T10:30:00Z'),
      );

      // When Người dùng mở Modal chi tiết thẻ "Thiết kế UI đăng nhập" (gọi GET /api/cards/:cardId/activities)
      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      // Then Danh sách Nhật ký hoạt động được hiển thị với hoạt động mới nhất ở trên cùng:
      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data).toHaveLength(5);

      const contents = json.data.map((item: { content: string }) => item.content);
      expect(contents).toEqual([
        "Member User đã thay đổi hạn chót của thẻ 'Thiết kế UI đăng nhập' thành 31/12/2026",
        "Member User đã cập nhật mô tả của thẻ 'Thiết kế UI đăng nhập'",
        "Member User đã di chuyển thẻ 'Thiết kế UI đăng nhập' từ 'Cần làm' sang 'Đang thực hiện'",
        "Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'",
        "Admin User đã tạo thẻ 'Thiết kế giao diện Đăng nhập'",
      ]);
    });
  });

  describe('Phân quyền và xử lý lỗi', () => {
    it('cho phép vai trò Observer xem nhật ký hoạt động', async () => {
      const ctx = await createActivityContext({ role: 'Observer' });
      await ctx.activityService.logCardCreated(ctx.cardId, ctx.user.id, 'Admin', 'Task 1');

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data).toHaveLength(1);
    });

    it('chặn người dùng không thuộc Board với 403 FORBIDDEN', async () => {
      const ctx = await createActivityContext({ role: null });

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
        headers: ctx.headers,
      });

      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({
        error: { code: 'FORBIDDEN' },
      });
    });

    it('từ chối yêu cầu không có token với 401 UNAUTHENTICATED', async () => {
      const ctx = await createActivityContext();

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities`,
      });

      expect(res.statusCode).toBe(401);
    });

    it('trả về 404 CARD_NOT_FOUND khi thẻ không tồn tại', async () => {
      const ctx = await createActivityContext();
      const nonExistentCardId = randomUUID();

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${nonExistentCardId}/activities`,
        headers: ctx.headers,
      });

      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({
        error: { code: 'CARD_NOT_FOUND' },
      });
    });

    it('từ chối cardId không phải UUID bằng 400 VALIDATION_ERROR', async () => {
      const ctx = await createActivityContext();

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/invalid-uuid/activities`,
        headers: ctx.headers,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });
    });

    it('từ chối query limit không hợp lệ bằng 400 VALIDATION_ERROR', async () => {
      const ctx = await createActivityContext();

      const res = await ctx.app.inject({
        method: 'GET',
        url: `/api/cards/${ctx.cardId}/activities?limit=invalid`,
        headers: ctx.headers,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });
    });
  });
});

