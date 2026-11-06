import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import {
  CardAssigneeError,
  getInitials,
  type AssignableMemberDto,
  type CardAssigneeDto,
  type CardAssigneeRepository,
} from '../src/cards/card.assignees.contracts.js';
import { createCardAssigneePostgresRepository } from '../src/cards/card.assignees.repository.js';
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
  const now = () => new Date('2026-11-03T00:00:00Z');
  const session = await createTokens(settings, now).issue(caller.id);

  const boardId = randomUUID();
  const cardId = randomUUID();

  // Test users
  const userA = { id: randomUUID(), fullName: 'Nguyễn Văn A', email: 'a.nguyen@flowboard.local' };
  const userB = { id: randomUUID(), fullName: 'Trần Thị B', email: 'b.tran@flowboard.local' };
  const userC = { id: randomUUID(), fullName: 'Lê Văn C', email: 'c.le@flowboard.local' }; // Non-board member

  const boardMemberIds = new Set([userA.id, userB.id, caller.id]);
  const cardAssigneesMap = new Map<string, CardAssigneeDto>();

  const repo: CardAssigneeRepository = {
    getAssignableMembers: vi.fn(async (targetBoardId, callerId) => {
      if (targetBoardId !== boardId) {
        throw new CardAssigneeError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
      }
      if (options.userRole === null || !boardMemberIds.has(callerId)) {
        throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }
      return [
        {
          id: userA.id,
          fullName: userA.fullName,
          email: userA.email,
          role: 'Member',
          avatarUrl: null,
          initials: getInitials(userA.fullName),
        },
        {
          id: userB.id,
          fullName: userB.fullName,
          email: userB.email,
          role: 'Admin',
          avatarUrl: null,
          initials: getInitials(userB.fullName),
        },
      ];
    }),

    assignMembers: vi.fn(async (targetCardId, userIds, callerId) => {
      if (targetCardId !== cardId) {
        throw new CardAssigneeError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      if (options.userRole === null || options.userRole === 'Observer' || !boardMemberIds.has(callerId)) {
        throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }
      for (const uid of userIds) {
        if (!boardMemberIds.has(uid)) {
          throw new CardAssigneeError(400, 'USER_NOT_BOARD_MEMBER', 'Người dùng không thuộc bảng làm việc này.');
        }
      }
      for (const uid of userIds) {
        const u = uid === userA.id ? userA : uid === userB.id ? userB : { id: uid, fullName: 'Unknown', email: 'unknown@test.com' };
        cardAssigneesMap.set(uid, {
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          avatarUrl: null,
          initials: getInitials(u.fullName),
        });
      }
      return { cardId, assignees: Array.from(cardAssigneesMap.values()) };
    }),

    unassignMember: vi.fn(async (targetCardId, targetUserId, callerId) => {
      if (targetCardId !== cardId) {
        throw new CardAssigneeError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      if (options.userRole === null || options.userRole === 'Observer' || !boardMemberIds.has(callerId)) {
        throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }
      cardAssigneesMap.delete(targetUserId);
      return { cardId, assignees: Array.from(cardAssigneesMap.values()) };
    }),

    getCardAssignees: vi.fn(async targetCardId => {
      if (targetCardId !== cardId) return [];
      return Array.from(cardAssigneesMap.values());
    }),
  };

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    cardAssigneeRepo: repo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  return {
    app,
    token: session.accessToken,
    boardId,
    cardId,
    userA,
    userB,
    userC,
    repo,
    cardAssigneesMap,
  };
}

describe('[PBI-016] Quản lý Thành viên phụ trách thẻ (Card Assignees)', () => {
  describe('0. Helper getInitials', () => {
    it('trích xuất ký tự viết tắt chính xác từ họ tên tiếng Việt có dấu', () => {
      expect(getInitials('Nguyễn Văn A')).toBe('NA');
      expect(getInitials('Trần Thị B')).toBe('TB');
      expect(getInitials('Lê Văn C')).toBe('LC');
    });

    it('trích xuất ký tự từ 1 từ hoặc email', () => {
      expect(getInitials('Single')).toBe('SI');
      expect(getInitials('john.doe@flowboard.local')).toBe('JO');
    });

    it('xử lý chuỗi rỗng an toàn', () => {
      expect(getInitials('')).toBe('');
      expect(getInitials('   ')).toBe('');
    });
  });

  describe('I. Kịch bản BDD Gherkin của khách hàng', () => {
    it('Scenario: Gán một thành viên vào thẻ (200 OK kèm avatar/initials)', async () => {
      const { app, token, cardId, userA } = await createFixture();

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [userA.id] },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.data.cardId).toBe(cardId);
      expect(body.data.assignees).toHaveLength(1);
      expect(body.data.assignees[0]).toMatchObject({
        id: userA.id,
        fullName: 'Nguyễn Văn A',
        email: 'a.nguyen@flowboard.local',
        initials: 'NA',
      });
    });

    it('Scenario: Gán nhiều thành viên vào thẻ (200 OK kèm cả Nguyễn Văn A và Trần Thị B)', async () => {
      const { app, token, cardId, userA, userB } = await createFixture();

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [userA.id, userB.id] },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.data.assignees).toHaveLength(2);
      expect(body.data.assignees.map((a: CardAssigneeDto) => a.fullName)).toEqual([
        'Nguyễn Văn A',
        'Trần Thị B',
      ]);
      expect(body.data.assignees.map((a: CardAssigneeDto) => a.initials)).toEqual(['NA', 'TB']);
    });

    it('Scenario: Bỏ gán một thành viên khỏi thẻ (200 OK và gỡ thành viên khỏi assignees)', async () => {
      const { app, token, cardId, userA, userB, cardAssigneesMap } = await createFixture();
      // Preset assignees
      cardAssigneesMap.set(userA.id, {
        id: userA.id,
        fullName: userA.fullName,
        email: userA.email,
        avatarUrl: null,
        initials: 'NA',
      });
      cardAssigneesMap.set(userB.id, {
        id: userB.id,
        fullName: userB.fullName,
        email: userB.email,
        avatarUrl: null,
        initials: 'TB',
      });

      const response = await app.inject({
        method: 'DELETE',
        url: `/api/cards/${cardId}/assignees/${userA.id}`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.data?.success ?? body.success).toBe(true);
      expect(body.message).toBe('Đã hủy phân công thành viên khỏi thẻ.');
      expect(body.data.assignees).toHaveLength(1);
      expect(body.data.assignees[0].id).toBe(userB.id);
    });

    it('Scenario: Chỉ hiển thị thành viên của Board trong danh sách gán (không có Lê Văn C)', async () => {
      const { app, token, boardId, userC } = await createFixture();

      const response = await app.inject({
        method: 'GET',
        url: `/api/boards/${boardId}/assignable-members`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.data).toHaveLength(2);
      const memberNames = body.data.map((m: AssignableMemberDto) => m.fullName);
      expect(memberNames).toContain('Nguyễn Văn A');
      expect(memberNames).toContain('Trần Thị B');
      expect(memberNames).not.toContain(userC.fullName);
    });
  });

  describe('II. Phân quyền (RBAC) & Tình huống biên (Edge Cases)', () => {
    it('từ chối và trả về 400 khi cố tình gán người dùng không thuộc Board ("Lê Văn C")', async () => {
      const { app, token, cardId, userC } = await createFixture();

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [userC.id] },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.error?.code ?? body.code).toBe('USER_NOT_BOARD_MEMBER');
      expect(body.error?.message ?? body.message).toBe('Người dùng không thuộc bảng làm việc này.');
    });

    it('chặn Observer khi cố tình gán thành viên vào thẻ (403 Forbidden)', async () => {
      const { app, token, cardId, userA } = await createFixture({ userRole: 'Observer' });

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [userA.id] },
      });

      expect(response.statusCode).toBe(403);
      const body = response.json();
      expect(body.error?.code ?? body.code).toBe('FORBIDDEN');
      expect(body.error?.message ?? body.message).toBe('Không đủ quyền thực hiện thao tác.');
    });

    it('chặn Observer khi cố tình bỏ gán thành viên khỏi thẻ (403 Forbidden)', async () => {
      const { app, token, cardId, userA } = await createFixture({ userRole: 'Observer' });

      const response = await app.inject({
        method: 'DELETE',
        url: `/api/cards/${cardId}/assignees/${userA.id}`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(403);
      const body = response.json();
      expect(body.error?.code ?? body.code).toBe('FORBIDDEN');
      expect(body.error?.message ?? body.message).toBe('Không đủ quyền thực hiện thao tác.');
    });

    it('cho phép Observer đọc danh sách thành viên khả dụng của Board (200 OK)', async () => {
      const { app, token, boardId } = await createFixture({ userRole: 'Observer' });

      const response = await app.inject({
        method: 'GET',
        url: `/api/boards/${boardId}/assignable-members`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data).toHaveLength(2);
    });

    it('chặn người ngoài Board xem danh sách thành viên (403 Forbidden)', async () => {
      const { app, token, boardId } = await createFixture({ userRole: null });

      const response = await app.inject({
        method: 'GET',
        url: `/api/boards/${boardId}/assignable-members`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error?.message ?? response.json().message).toBe('Không đủ quyền thực hiện thao tác.');
    });

    it('yêu cầu xác thực (401) khi không truyền token Bearer', async () => {
      const { app, cardId, boardId } = await createFixture();

      const resPost = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/assignees`,
        payload: { userIds: [randomUUID()] },
      });
      expect(resPost.statusCode).toBe(401);

      const resGet = await app.inject({
        method: 'GET',
        url: `/api/boards/${boardId}/assignable-members`,
      });
      expect(resGet.statusCode).toBe(401);

      const resDel = await app.inject({
        method: 'DELETE',
        url: `/api/cards/${cardId}/assignees/${randomUUID()}`,
      });
      expect(resDel.statusCode).toBe(401);
    });

    it('trả về 404 khi thẻ không tồn tại', async () => {
      const { app, token, userA } = await createFixture();
      const nonExistentCardId = randomUUID();

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${nonExistentCardId}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [userA.id] },
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().error?.message ?? response.json().message).toBe('Không tìm thấy thẻ.');
    });

    it('trả về 404 khi bảng không tồn tại lúc lấy danh sách thành viên', async () => {
      const { app, token } = await createFixture();
      const nonExistentBoardId = randomUUID();

      const response = await app.inject({
        method: 'GET',
        url: `/api/boards/${nonExistentBoardId}/assignable-members`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().error?.message ?? response.json().message).toBe('Không tìm thấy bảng.');
    });

    it('tính lũy đẳng: loại bỏ trùng lặp khi payload truyền mảng trùng [uA, uA]', async () => {
      const { app, token, cardId, userA } = await createFixture();

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [userA.id, userA.id] },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.assignees).toHaveLength(1);
    });

    it('trả về 400 validation error khi payload hoặc params sai định dạng UUID', async () => {
      const { app, token } = await createFixture();

      const resInvalidCard = await app.inject({
        method: 'POST',
        url: '/api/cards/invalid-uuid/assignees',
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [randomUUID()] },
      });
      expect(resInvalidCard.statusCode).toBe(400);

      const resEmptyUserIds = await app.inject({
        method: 'POST',
        url: `/api/cards/${randomUUID()}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [] },
      });
      expect(resEmptyUserIds.statusCode).toBe(400);
    });

    it('xử lý lỗi bất ngờ và trả về 500 với thông báo quy định', async () => {
      const { app, token, cardId, userA, repo } = await createFixture();
      vi.mocked(repo.assignMembers).mockRejectedValueOnce(new Error('Unexpected DB error'));

      const response = await app.inject({
        method: 'POST',
        url: `/api/cards/${cardId}/assignees`,
        headers: { authorization: `Bearer ${token}` },
        payload: { userIds: [userA.id] },
      });

      expect(response.statusCode).toBe(500);
      const body = response.json();
      expect(body.error?.code ?? body.code).toBe('INTERNAL_ERROR');
      expect(body.error?.message ?? body.message).toBe('Đã xảy ra lỗi trong quá trình cập nhật thành viên phụ trách thẻ. Vui lòng thử lại sau.');
    });
  });

  describe('III. Logic PostgreSQL Repository & Transactions', () => {
    it('thực hiện truy vấn với khóa FOR UPDATE và rollback khi xảy ra lỗi', async () => {
      const executedQueries: string[] = [];
      const mockClient = {
        query: vi.fn(async (sql: string) => {
          executedQueries.push(sql);
          if (sql === 'BEGIN' || sql === 'ROLLBACK' || sql === 'COMMIT') {
            return { rows: [] };
          }
          if (sql.includes('SELECT c.id, l.board_id')) {
            return { rows: [{ id: 'card-1', board_id: 'board-1' }] };
          }
          if (sql.includes('SELECT role FROM board_members')) {
            return { rows: [{ role: 'Member' }] };
          }
          if (sql.includes('SELECT user_id FROM board_members')) {
            return { rows: [{ user_id: 'user-1' }] };
          }
          if (sql.includes('INSERT INTO card_assignees')) {
            throw new Error('Disk failure');
          }
          return { rows: [] };
        }),
        release: vi.fn(),
      };

      const mockPool = {
        connect: vi.fn(async () => mockClient),
        query: vi.fn(),
      };

      const repo = createCardAssigneePostgresRepository(mockPool as any);
      await expect(
        repo.assignMembers('card-1', ['user-1'], 'caller-1'),
      ).rejects.toThrow('Disk failure');

      expect(executedQueries).toContain('BEGIN');
      expect(executedQueries).toContain('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalled();
      const selectQuery = executedQueries.find(q => q.includes('SELECT c.id, l.board_id'));
      expect(selectQuery).toContain('FOR UPDATE');
    });
  });
});
