import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import {
  CommentError,
  getInitials,
  type CommentRepository,
} from '../src/comments/comment.contracts.js';
import { createTokens } from '../src/tokens.js';
import type { EmailNotificationService } from '../src/email-notifications/contracts.js';
import type { MentionSelection } from '../src/comments/mention.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

interface FixtureOptions {
  callerRole?: 'Admin' | 'Member' | 'Observer' | null;
  emailNotificationService?: EmailNotificationService;
}

async function createFixture(options: FixtureOptions = { callerRole: 'Member' }) {
  const settings = config();
  const caller = fixtureUser(null);
  caller.fullName = 'Member User';
  caller.email = 'member@flowboard.local';

  const adminUser = fixtureUser(null);
  adminUser.fullName = 'Admin User';
  adminUser.email = 'admin@flowboard.local';

  const observerUser = fixtureUser(null);
  observerUser.fullName = 'Observer User';
  observerUser.email = 'observer@flowboard.local';

  const otherMember = fixtureUser(null);
  otherMember.fullName = 'Other Member';
  otherMember.email = 'other@flowboard.local';

  const nonMember = fixtureUser(null);
  nonMember.fullName = 'Non Member';
  nonMember.email = 'nonmember@flowboard.local';

  const authRepo = new MemoryRepository();
  for (const u of [caller, adminUser, observerUser, otherMember, nonMember]) {
    authRepo.users.set(u.id, u);
  }

  const now = () => new Date('2026-11-04T12:00:00Z');
  const tokenIssuer = createTokens(settings, now);

  const callerToken = (await tokenIssuer.issue(caller.id)).accessToken;
  const adminToken = (await tokenIssuer.issue(adminUser.id)).accessToken;
  const observerToken = (await tokenIssuer.issue(observerUser.id)).accessToken;
  const otherToken = (await tokenIssuer.issue(otherMember.id)).accessToken;
  const nonMemberToken = (await tokenIssuer.issue(nonMember.id)).accessToken;

  const cardId = randomUUID();
  const userRoles = new Map<string, 'Admin' | 'Member' | 'Observer' | null>([
    [caller.id, options.callerRole ?? 'Member'],
    [adminUser.id, 'Admin'],
    [observerUser.id, 'Observer'],
    [otherMember.id, 'Member'],
    [nonMember.id, null],
  ]);

  const commentsMap = new Map<string, {
    id: string;
    cardId: string;
    authorId: string;
    content: string;
    isEdited: boolean;
    createdAt: string;
    updatedAt: string;
  }>();

  const repo: CommentRepository = {
    getCardComments: vi.fn(async (targetCardId, callerId) => {
      if (targetCardId !== cardId) {
        throw new CommentError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      const role = userRoles.get(callerId);
      if (!role) {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền xem bình luận trong bảng này.');
      }

      const list = Array.from(commentsMap.values())
        .filter(c => c.cardId === targetCardId)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

      return list.map(c => {
        const u = authRepo.users.get(c.authorId)!;
        return {
          id: c.id,
          cardId: c.cardId,
          content: c.content,
          isEdited: c.isEdited,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          author: {
            id: u.id,
            fullName: u.fullName ?? 'Thành viên',
            email: u.email,
            avatarUrl: null,
            initials: getInitials(u.fullName || u.email),
          },
        };
      });
    }),

    createComment: vi.fn(async (targetCardId, content, callerId, selections?: MentionSelection[]) => {
      if (targetCardId !== cardId) {
        throw new CommentError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      const role = userRoles.get(callerId);
      if (!role) {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }
      if (role === 'Observer') {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const id = randomUUID();
      const timestamp = new Date().toISOString();
      const record = {
        id,
        cardId: targetCardId,
        authorId: callerId,
        content,
        isEdited: false,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      commentsMap.set(id, record);

      const u = authRepo.users.get(callerId)!;
      return {
        id,
        cardId: targetCardId,
        content,
        isEdited: false,
        createdAt: timestamp,
        updatedAt: timestamp,
        author: {
          id: u.id,
          fullName: u.fullName ?? 'Thành viên',
          email: u.email,
          avatarUrl: null,
          initials: getInitials(u.fullName || u.email),
        },
        mentions: (selections ?? []).map(selection => ({
          ...selection,
          displayName: content.slice(selection.start + 1, selection.end),
          isActive: selection.userId !== null,
        })),
      };
    }),

    updateComment: vi.fn(async (commentId, content, callerId) => {
      const comment = commentsMap.get(commentId);
      if (!comment) {
        throw new CommentError(404, 'COMMENT_NOT_FOUND', 'Không tìm thấy bình luận.');
      }

      const role = userRoles.get(callerId);
      if (!role) {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }
      if (role === 'Observer') {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }
      if (comment.authorId !== callerId) {
        throw new CommentError(403, 'FORBIDDEN', 'Bạn chỉ có thể chỉnh sửa bình luận của chính mình.');
      }

      comment.content = content;
      comment.isEdited = true;
      comment.updatedAt = new Date().toISOString();

      const u = authRepo.users.get(comment.authorId)!;
      return {
        id: comment.id,
        cardId: comment.cardId,
        content: comment.content,
        isEdited: comment.isEdited,
        newMentionUserIds: [],
        createdAt: comment.createdAt,
        updatedAt: comment.updatedAt,
        author: {
          id: u.id,
          fullName: u.fullName ?? 'Thành viên',
          email: u.email,
          avatarUrl: null,
          initials: getInitials(u.fullName || u.email),
        },
      };
    }),

    deleteComment: vi.fn(async (commentId, callerId) => {
      const comment = commentsMap.get(commentId);
      if (!comment) {
        throw new CommentError(404, 'COMMENT_NOT_FOUND', 'Không tìm thấy bình luận.');
      }

      const role = userRoles.get(callerId);
      if (!role) {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }
      if (role === 'Observer') {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const isOwner = comment.authorId === callerId;
      const isAdmin = role === 'Admin';
      if (!isOwner && !isAdmin) {
        throw new CommentError(403, 'FORBIDDEN', 'Bạn không có quyền xóa bình luận này.');
      }

      commentsMap.delete(commentId);
    }),
  };

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    commentRepo: repo,
    emailNotificationService: options.emailNotificationService,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  return {
    app,
    cardId,
    commentsMap,
    users: {
      caller: { id: caller.id, fullName: caller.fullName!, email: caller.email, token: callerToken, role: options.callerRole ?? 'Member' },
      admin: { id: adminUser.id, fullName: adminUser.fullName!, email: adminUser.email, token: adminToken, role: 'Admin' },
      observer: { id: observerUser.id, fullName: observerUser.fullName!, email: observerUser.email, token: observerToken, role: 'Observer' },
      otherMember: { id: otherMember.id, fullName: otherMember.fullName!, email: otherMember.email, token: otherToken, role: 'Member' },
      nonMember: { id: nonMember.id, fullName: nonMember.fullName!, email: nonMember.email, token: nonMemberToken, role: null },
    },
    repo,
  };
}

describe('[PBI-018] Tính năng Bình luận (Comments) trong thẻ', () => {
  describe('Helper getInitials', () => {
    it('returns 2 uppercase characters from full name or email', () => {
      expect(getInitials('Nguyễn Văn Thắng')).toBe('NT');
      expect(getInitials('Member User')).toBe('MU');
      expect(getInitials('Thắng')).toBe('TH');
      expect(getInitials('user@domain.com')).toBe('US');
      expect(getInitials('')).toBe('');
    });
  });

  describe('Scenario 1: Thêm một bình luận mới vào thẻ (POST /api/cards/:cardId/comments)', () => {
    it('cho phép Member đăng bình luận thành công với HTTP 201 và dữ liệu tác giả', async () => {
      const fixture = await createFixture();
      const content = 'Cần cập nhật lại màu sắc nút Đăng nhập theo design system mới.';

      const res = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data).toBeDefined();
      expect(json.data.id).toBeDefined();
      expect(json.data.cardId).toBe(fixture.cardId);
      expect(json.data.content).toBe(content);
      expect(json.data.isEdited).toBe(false);
      expect(json.data.author.id).toBe(fixture.users.caller.id);
      expect(json.data.author.fullName).toBe('Member User');
      expect(json.data.author.email).toBe('member@flowboard.local');
      expect(json.data.author.avatarUrl).toBeNull();
      expect(json.data.author.initials).toBe('MU');
      expect(json.data.createdAt).toBeDefined();
      expect(json.data.updatedAt).toBeDefined();
    });

    it('gửi email mention cho thành viên được nhắc, không gửi mention cho người thực hiện', async () => {
      const notifyCardComment = vi.fn(async () => {});
      const notifyCommentMention = vi.fn(async () => {});
      const emailNotificationService = {
        notifyCardComment,
        notifyCommentMention,
      } as unknown as EmailNotificationService;
      const fixture = await createFixture({ emailNotificationService });
      const content = '@Other Member @Member User';

      const res = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: {
          content,
          mentions: [
            { userId: fixture.users.otherMember.id, start: 0, end: 13 },
            { userId: fixture.users.caller.id, start: 14, end: 26 },
          ],
        },
      });

      expect(res.statusCode).toBe(201);
      expect(notifyCardComment).toHaveBeenCalledWith(
        fixture.cardId,
        res.json().data.id,
        content,
        fixture.users.caller.id,
        [fixture.users.otherMember.id],
      );
      expect(notifyCommentMention).toHaveBeenCalledWith(
        fixture.cardId,
        res.json().data.id,
        content,
        [fixture.users.otherMember.id],
        fixture.users.caller.id,
      );
    });
  });

  describe('Scenario 2: Xem danh sách bình luận trong thẻ (GET /api/cards/:cardId/comments)', () => {
    it('trả về danh sách bình luận theo thứ tự thời gian tăng dần kèm avatar và tác giả', async () => {
      const fixture = await createFixture();

      // Thêm 2 bình luận
      const res1 = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Bình luận 1: Bắt đầu triển khai' },
      });
      expect(res1.statusCode).toBe(201);

      const res2 = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.otherMember.token}` },
        payload: { content: 'Bình luận 2: Đã xem xét thiết kế' },
      });
      expect(res2.statusCode).toBe(201);

      // Lấy danh sách
      const listRes = await fixture.app.inject({
        method: 'GET',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
      });

      expect(listRes.statusCode).toBe(200);
      const json = listRes.json();
      expect(json.data).toHaveLength(2);
      expect(json.data[0].content).toBe('Bình luận 1: Bắt đầu triển khai');
      expect(json.data[0].author.initials).toBe('MU');
      expect(json.data[1].content).toBe('Bình luận 2: Đã xem xét thiết kế');
      expect(json.data[1].author.fullName).toBe('Other Member');
      expect(json.data[1].author.initials).toBe('OM');
    });
  });

  describe('Scenario 3: Người tạo bình luận chỉnh sửa nội dung của mình (PATCH /api/comments/:id)', () => {
    it('cho phép chỉnh sửa nội dung và đánh dấu isEdited: true', async () => {
      const fixture = await createFixture();

      // Tạo bình luận ban đầu
      const postRes = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Thiết kế nút ban đầu.' },
      });
      const created = postRes.json().data;

      // Chỉnh sửa
      const updatedContent = 'Đã cập nhật lại màu sắc nút Đăng nhập theo design system v2.';
      const patchRes = await fixture.app.inject({
        method: 'PATCH',
        url: `/api/comments/${created.id}`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: updatedContent },
      });

      expect(patchRes.statusCode).toBe(200);
      const updated = patchRes.json().data;
      expect(updated.id).toBe(created.id);
      expect(updated.content).toBe(updatedContent);
      expect(updated.isEdited).toBe(true);
    });
  });

  describe('Scenario 4: Người khác cố tình sửa bình luận bị từ chối', () => {
    it('trả về HTTP 403 Forbidden khi người khác cố sửa bình luận không phải của mình', async () => {
      const fixture = await createFixture();

      // Caller tạo bình luận
      const postRes = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Bình luận của Member User' },
      });
      const created = postRes.json().data;

      // Other member cố tình sửa
      const patchRes = await fixture.app.inject({
        method: 'PATCH',
        url: `/api/comments/${created.id}`,
        headers: { authorization: `Bearer ${fixture.users.otherMember.token}` },
        payload: { content: 'Nội dung bị phá hoại' },
      });

      expect(patchRes.statusCode).toBe(403);
      const json = patchRes.json();
      expect(json.error.code).toBe('FORBIDDEN');
      expect(json.error.message).toContain('Bạn chỉ có thể chỉnh sửa bình luận của chính mình.');
    });
  });

  describe('Scenario 5: Người tạo bình luận tự xóa bình luận của mình (DELETE /api/comments/:id)', () => {
    it('cho phép người tạo xóa bình luận của chính mình với HTTP 200', async () => {
      const fixture = await createFixture();

      // Tạo bình luận
      const postRes = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Bình luận chuẩn bị xóa' },
      });
      const created = postRes.json().data;

      // Xóa bình luận
      const deleteRes = await fixture.app.inject({
        method: 'DELETE',
        url: `/api/comments/${created.id}`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
      });

      expect(deleteRes.statusCode).toBe(200);
      const json = deleteRes.json();
      expect(json.data.success).toBe(true);
      expect(json.message).toContain('Đã xóa bình luận thành công.');

      // Kiểm tra danh sách không còn bình luận này
      const listRes = await fixture.app.inject({
        method: 'GET',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
      });
      expect(listRes.json().data).toHaveLength(0);
    });
  });

  describe('Scenario 6: Người khác cố tình xóa bình luận bị từ chối', () => {
    it('trả về HTTP 403 Forbidden khi thành viên thường cố xóa bình luận của người khác', async () => {
      const fixture = await createFixture();

      // Caller tạo bình luận
      const postRes = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Bình luận của Member User' },
      });
      const created = postRes.json().data;

      // Other member (vai trò Member) cố xóa
      const deleteRes = await fixture.app.inject({
        method: 'DELETE',
        url: `/api/comments/${created.id}`,
        headers: { authorization: `Bearer ${fixture.users.otherMember.token}` },
      });

      expect(deleteRes.statusCode).toBe(403);
      const json = deleteRes.json();
      expect(json.error.code).toBe('FORBIDDEN');
      expect(json.error.message).toContain('Bạn không có quyền xóa bình luận này.');
    });
  });

  describe('Scenario 7: Quản trị viên (Admin) có quyền xóa bình luận vi phạm của người khác', () => {
    it('cho phép Admin kiểm duyệt và xóa bình luận của người khác thành công', async () => {
      const fixture = await createFixture();

      // Member tạo bình luận vi phạm
      const postRes = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Nội dung spam vi phạm quy tắc nhóm' },
      });
      const created = postRes.json().data;

      // Admin User xóa bình luận này
      const deleteRes = await fixture.app.inject({
        method: 'DELETE',
        url: `/api/comments/${created.id}`,
        headers: { authorization: `Bearer ${fixture.users.admin.token}` },
      });

      expect(deleteRes.statusCode).toBe(200);
      expect(deleteRes.json().data.success).toBe(true);

      // Đảm bảo không còn trong danh sách
      const listRes = await fixture.app.inject({
        method: 'GET',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.admin.token}` },
      });
      expect(listRes.json().data).toHaveLength(0);
    });
  });

  describe('Scenario 8: Observer chỉ có quyền xem bình luận, không được thêm bình luận', () => {
    it('cho phép Observer đọc bình luận nhưng chặn ghi với HTTP 403 Forbidden', async () => {
      const fixture = await createFixture();

      // Member tạo bình luận
      await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Bình luận hợp lệ' },
      });

      // Observer đọc bình luận -> 200 OK
      const getRes = await fixture.app.inject({
        method: 'GET',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.observer.token}` },
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().data).toHaveLength(1);

      // Observer cố tình thêm bình luận -> 403 Forbidden
      const postRes = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.observer.token}` },
        payload: { content: 'Observer cố tình thêm bình luận' },
      });
      expect(postRes.statusCode).toBe(403);
      expect(postRes.json().error.code).toBe('FORBIDDEN');
      expect(postRes.json().error.message).toContain('Không đủ quyền thực hiện thao tác.');
    });
  });

  describe('Edge cases and validations', () => {
    it('từ chối nội dung bình luận rỗng hoặc chỉ có khoảng trắng (HTTP 400)', async () => {
      const fixture = await createFixture();

      const res = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: '     ' },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('Nội dung bình luận không được để trống.');
    });

    it('từ chối bình luận vượt quá 2000 ký tự (HTTP 400)', async () => {
      const fixture = await createFixture();
      const longContent = 'A'.repeat(2001);

      const res = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: longContent },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('không vượt quá 2000 ký tự');
    });

    it('từ chối khi chỉnh sửa bình luận với nội dung rỗng (HTTP 400)', async () => {
      const fixture = await createFixture();
      const postRes = await fixture.app.inject({
        method: 'POST',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Bình luận ban đầu' },
      });
      const created = postRes.json().data;

      const patchRes = await fixture.app.inject({
        method: 'PATCH',
        url: `/api/comments/${created.id}`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: '   ' },
      });

      expect(patchRes.statusCode).toBe(400);
      expect(patchRes.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('trả về 404 CARD_NOT_FOUND khi thẻ không tồn tại', async () => {
      const fixture = await createFixture();
      const nonExistentCardId = randomUUID();

      const res = await fixture.app.inject({
        method: 'GET',
        url: `/api/cards/${nonExistentCardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
      });

      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('CARD_NOT_FOUND');
    });

    it('trả về 404 COMMENT_NOT_FOUND khi bình luận không tồn tại', async () => {
      const fixture = await createFixture();
      const nonExistentCommentId = randomUUID();

      const res = await fixture.app.inject({
        method: 'PATCH',
        url: `/api/comments/${nonExistentCommentId}`,
        headers: { authorization: `Bearer ${fixture.users.caller.token}` },
        payload: { content: 'Sửa nội dung' },
      });

      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('COMMENT_NOT_FOUND');
    });

    it('trả về 403 FORBIDDEN khi người dùng không thuộc Board', async () => {
      const fixture = await createFixture();

      const res = await fixture.app.inject({
        method: 'GET',
        url: `/api/cards/${fixture.cardId}/comments`,
        headers: { authorization: `Bearer ${fixture.users.nonMember.token}` },
      });

      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('FORBIDDEN');
    });

    it('trả về 401 UNAUTHENTICATED khi không có Authorization header', async () => {
      const fixture = await createFixture();

      const res = await fixture.app.inject({
        method: 'GET',
        url: `/api/cards/${fixture.cardId}/comments`,
      });

      expect(res.statusCode).toBe(401);
    });
  });
});
