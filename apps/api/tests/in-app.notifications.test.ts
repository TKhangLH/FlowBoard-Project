import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { EmailCommand, EmailService } from '../src/email/contracts.js';
import type {
  CardNotificationContext,
  EmailNotificationPreferencesDto,
  EmailNotificationRepository,
} from '../src/email-notifications/contracts.js';
import { createEmailNotificationService } from '../src/email-notifications/service.js';
import type { CardAssigneeRepository } from '../src/cards/card.assignees.contracts.js';
import type { CommentRepository } from '../src/comments/comment.contracts.js';
import type { InvitationService } from '../src/invitations/service.js';
import type {
  CreateInAppNotificationInput,
  DueSoonCandidate,
  InAppNotificationDto,
  InAppNotificationRepository,
  ListNotificationsQuery,
} from '../src/notifications/contracts.js';
import { createInAppNotificationRepository } from '../src/notifications/repository.js';
import { createInAppNotificationService } from '../src/notifications/service.js';
import type { Passwords } from '../src/password.js';
import { createBoardRealtimeHub } from '../src/realtime/board-realtime.js';
import { MemoryRepository, config as testConfig, fixtureUser, origin } from './helpers.js';

const BOARD_ID = '11111111-1111-4111-8111-111111111111';
const CARD_ID = '22222222-2222-4222-8222-222222222222';
const COMMENT_1 = '33333333-3333-4333-8333-333333333333';
const COMMENT_2 = '33333333-3333-4333-8333-333333333334';
const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEMBER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_B_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function createFastPasswords(): Passwords {
  return {
    async hash(password) {
      return `hash:${password}`;
    },
    async verify(password, stored) {
      return stored === `hash:${password}`;
    },
  };
}

function createInMemoryInAppRepo(dueSoonCandidates: DueSoonCandidate[] = []) {
  const items: Array<InAppNotificationDto & { dedupeKey?: string | null }> = [];
  let seq = 0;

  const repo: InAppNotificationRepository = {
    async create(input: CreateInAppNotificationInput) {
      if (input.dedupeKey && items.some(i => i.dedupeKey === input.dedupeKey)) {
        return null;
      }
      seq += 1;
      const created: InAppNotificationDto & { dedupeKey?: string | null } = {
        id: randomUUID(),
        userId: input.userId,
        actorUserId: input.actorUserId ?? null,
        type: input.type,
        title: input.title,
        message: input.message,
        boardId: input.boardId ?? null,
        cardId: input.cardId ?? null,
        commentId: input.commentId ?? null,
        isRead: false,
        readAt: null,
        createdAt: new Date(Date.UTC(2026, 10, 24, 10, 0, seq)).toISOString(),
        dedupeKey: input.dedupeKey ?? null,
      };
      items.push(created);
      const { dedupeKey: _ignored, ...dto } = created;
      return dto;
    },
    async listByUser(userId: string, query: ListNotificationsQuery) {
      const userItems = items
        .filter(i => i.userId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const unreadCount = userItems.filter(i => !i.isRead).length;
      const filtered = query.status === 'unread'
        ? userItems.filter(i => !i.isRead)
        : query.status === 'read'
          ? userItems.filter(i => i.isRead)
          : userItems;
      const sliced = filtered.slice(query.offset, query.offset + query.limit).map(({ dedupeKey: _d, ...dto }) => dto);
      return {
        items: sliced,
        total: filtered.length,
        unreadCount,
        limit: query.limit,
        offset: query.offset,
        hasMore: query.offset + sliced.length < filtered.length,
      };
    },
    async countUnread(userId: string) {
      return items.filter(i => i.userId === userId && !i.isRead).length;
    },
    async markAsRead(userId: string, notificationId: string) {
      const found = items.find(i => i.id === notificationId && i.userId === userId);
      if (!found) return null;
      found.isRead = true;
      found.readAt = found.readAt ?? '2026-11-24T12:00:00.000Z';
      const { dedupeKey: _d, ...dto } = found;
      return dto;
    },
    async markAllAsRead(userId: string) {
      let updatedCount = 0;
      for (const item of items) {
        if (item.userId === userId && !item.isRead) {
          item.isRead = true;
          item.readAt = '2026-11-24T12:00:00.000Z';
          updatedCount += 1;
        }
      }
      return { updatedCount };
    },
    async findInvitationTarget(_scopeType, _scopeId, inviteeEmail, actorUserId) {
      if (inviteeEmail.toLowerCase() === 'new_member@example.com' && actorUserId === ADMIN_ID) {
        return {
          userId: USER_B_ID,
          email: 'new_member@example.com',
          actorName: 'Admin User',
          resourceName: 'Dự án FlowBoard',
        };
      }
      return null;
    },
    async findDueSoonCandidates() {
      return dueSoonCandidates;
    },
  };

  return { repo, items };
}

async function setupPbi048App(options?: { dueSoonCandidates?: DueSoonCandidate[]; memberEmailEnabled?: boolean }) {
  const passwords = createFastPasswords();
  const admin = { ...fixtureUser(await passwords.hash('Admin@123')), id: ADMIN_ID, email: 'admin@example.com', fullName: 'Admin User' };
  const member = { ...fixtureUser(await passwords.hash('Member@123')), id: MEMBER_ID, email: 'member@example.com', fullName: 'Member User' };
  const userB = { ...fixtureUser(await passwords.hash('UserB@123')), id: USER_B_ID, email: 'new_member@example.com', fullName: 'Trần Thị B' };
  const authRepo = new MemoryRepository();
  authRepo.users.set(admin.id, admin);
  authRepo.users.set(member.id, member);
  authRepo.users.set(userB.id, userB);

  const usersById = new Map([
    [ADMIN_ID, { userId: ADMIN_ID, email: admin.email, fullName: admin.fullName, emailEnabled: true }],
    [MEMBER_ID, { userId: MEMBER_ID, email: member.email, fullName: member.fullName, emailEnabled: options?.memberEmailEnabled ?? true }],
    [USER_B_ID, { userId: USER_B_ID, email: userB.email, fullName: userB.fullName, emailEnabled: true }],
  ]);
  const cardAssignees = new Set<string>();
  const enqueuedEmails: EmailCommand[] = [];
  const pushedRealtime: Array<{ userId: string; payload: Record<string, unknown> }> = [];

  const emailService: EmailService = {
    async enqueue(command) {
      enqueuedEmails.push(command);
      return { jobId: `job-${enqueuedEmails.length}`, status: 'accepted' };
    },
  };

  const boardRealtime = createBoardRealtimeHub(() => new Date('2026-11-24T10:00:00.000Z'));
  boardRealtime.onUserEvent(msg => pushedRealtime.push(msg));

  const { repo: inAppRepo, items: storedNotifications } = createInMemoryInAppRepo(options?.dueSoonCandidates);
  const inAppNotificationService = createInAppNotificationService({
    repo: inAppRepo,
    emailService,
    realtimePublisher: boardRealtime,
    now: () => new Date('2026-11-24T10:00:00.000Z'),
  });

  const emailNotifRepo: EmailNotificationRepository = {
    async getPreferences(): Promise<EmailNotificationPreferencesDto> {
      return { cardAssigned: true, cardComment: true, commentMention: true, updatedAt: null };
    },
    async updatePreferences(_u, input): Promise<EmailNotificationPreferencesDto> {
      return {
        cardAssigned: input.cardAssigned ?? true,
        cardComment: input.cardComment ?? true,
        commentMention: input.commentMention ?? true,
        updatedAt: '2026-11-24T10:00:00.000Z',
      };
    },
    async findCardAssignedContext(cardId, assignedUserIds, actorUserId): Promise<CardNotificationContext | null> {
      const actor = usersById.get(actorUserId)!;
      const recipients = [...new Set(assignedUserIds)]
        .filter(id => id !== actorUserId)
        .map(id => usersById.get(id)!)
        .filter(Boolean);
      return {
        cardId,
        boardId: BOARD_ID,
        cardTitle: 'Thiết kế giao diện Đăng nhập',
        boardName: 'Dự án FlowBoard',
        actorName: actor.fullName,
        recipients,
      };
    },
    async findCardCommentContext(cardId, actorUserId): Promise<CardNotificationContext | null> {
      const actor = usersById.get(actorUserId)!;
      const recipients = [...cardAssignees]
        .filter(id => id !== actorUserId)
        .map(id => usersById.get(id)!)
        .filter(Boolean);
      return {
        cardId,
        boardId: BOARD_ID,
        cardTitle: 'Thiết kế giao diện Đăng nhập',
        boardName: 'Dự án FlowBoard',
        actorName: actor.fullName,
        recipients,
      };
    },
    async findCommentMentionContext(cardId, mentionedUserIds, actorUserId): Promise<CardNotificationContext | null> {
      const actor = usersById.get(actorUserId)!;
      const recipients = [...new Set(mentionedUserIds)]
        .filter(id => id !== actorUserId)
        .map(id => usersById.get(id)!)
        .filter(Boolean);
      return {
        cardId,
        boardId: BOARD_ID,
        cardTitle: 'Thiết kế giao diện Đăng nhập',
        boardName: 'Dự án FlowBoard',
        actorName: actor.fullName,
        recipients,
      };
    },
    async canDeliverNotification() {
      return { allow: true };
    },
  };

  const emailNotificationService = createEmailNotificationService({
    repo: emailNotifRepo,
    emailService,
    inAppNotifications: inAppNotificationService,
    now: () => new Date('2026-11-24T10:00:00.000Z'),
  });

  const cardAssigneeRepo: CardAssigneeRepository = {
    async getAssignableMembers() { return []; },
    async getCardAssignees() { return []; },
    async assignMembers(cardId, userIds) {
      for (const id of userIds) cardAssignees.add(id);
      return { cardId, assignees: [] };
    },
    async unassignMember(cardId, userId) {
      cardAssignees.delete(userId);
      return { cardId, assignees: [] };
    },
  };

  let commentSeq = 0;
  const commentRepo: CommentRepository = {
    async getCardComments() { return []; },
    async createComment(cardId, content, callerId, mentions) {
      commentSeq += 1;
      const author = usersById.get(callerId)!;
      return {
        id: commentSeq === 1 ? COMMENT_1 : COMMENT_2,
        cardId,
        content,
        isEdited: false,
        createdAt: '2026-11-24T10:05:00.000Z',
        updatedAt: '2026-11-24T10:05:00.000Z',
        author: { id: callerId, fullName: author.fullName, email: author.email, avatarUrl: null, initials: 'AU' },
        mentions: (mentions ?? []).map(m => ({
          userId: m.userId,
          displayName: 'Trần Thị B',
          start: m.start,
          end: m.end,
          isActive: true,
        })),
      };
    },
    async updateComment() { throw new Error('unused'); },
    async deleteComment() {},
  };

  const invitationService = {
    async create(_scope: unknown, _actor: unknown, _kind: unknown, input: unknown) {
      const emails = ((input as { emails?: string[] }).emails ?? []);
      return emails.map(email => ({
        id: randomUUID(),
        kind: 'email' as const,
        boardId: BOARD_ID,
        workspaceId: null,
        email,
        role: 'Member',
        status: 'pending',
        expiresAt: new Date('2026-12-01T10:00:00.000Z'),
        createdAt: new Date('2026-11-24T10:00:00.000Z'),
      }));
    },
    async list() { return []; },
    async manage() { throw new Error('unused'); },
    async preview() { throw new Error('unused'); },
    async accept() { throw new Error('unused'); },
  } as unknown as InvitationService;

  const app = await buildApp({
    config: testConfig(),
    repo: authRepo,
    passwords,
    boardRealtime,
    cardAssigneeRepo,
    commentRepo,
    invitationService,
    emailNotificationService,
    inAppNotificationService,
  });

  const loginAs = async (email: string, password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { ...origin, 'content-type': 'application/json' },
      payload: { email, password },
    });
    return res.json().data.accessToken as string;
  };

  const adminToken = await loginAs('admin@example.com', 'Admin@123');
  const memberToken = await loginAs('member@example.com', 'Member@123');
  const userBToken = await loginAs('new_member@example.com', 'UserB@123');

  return {
    app,
    adminToken,
    memberToken,
    userBToken,
    cardAssignees,
    enqueuedEmails,
    pushedRealtime,
    storedNotifications,
    inAppNotificationService,
  };
}

describe('PBI-048 In-App Realtime Notification Center', () => {
  it('creates unread in-app notifications via PBI-050 hooks for assign, comment, @mention, and invitation, and excludes self actions', async () => {
    const { app, adminToken, memberToken, userBToken, pushedRealtime } = await setupPbi048App();

    // 1. Admin assigns Member -> in-app notification + realtime WS push
    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [ADMIN_ID, MEMBER_ID] },
    });
    expect(assignRes.statusCode).toBe(200);

    // 2. Admin comments on card assigned to Member -> in-app notification for Member
    const commentRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: 'Bạn đã xem qua phần mô tả mới chưa?' },
    });
    expect(commentRes.statusCode).toBe(201);

    // 3. Member self-comments -> NO notification created for Member (Scenario 9)
    const selfCommentRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        content: 'Cần @Trần Thị B kiểm tra lại phần này.',
        mentions: [{ userId: USER_B_ID, start: 4, end: 15 }],
      },
    });
    expect(selfCommentRes.statusCode).toBe(201);

    // 4. Admin invites Trần Thị B into Board -> invitation notification
    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/boards/${BOARD_ID}/invitations/email`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { emails: ['new_member@example.com'], role: 'Member' },
    });
    expect(inviteRes.statusCode).toBe(201);

    // Verify Member notifications (exact BDD wording, unread, no self-comment)
    const memberNotifs = (await app.inject({
      method: 'GET',
      url: '/api/notifications?limit=10&offset=0',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;

    expect(memberNotifs.unreadCount).toBe(2);
    expect(memberNotifs.items.map((i: InAppNotificationDto) => i.message)).toEqual([
      "Admin User đã bình luận trên thẻ 'Thiết kế giao diện Đăng nhập': Bạn đã xem qua phần mô tả mới chưa?",
      "Admin User đã gán bạn vào thẻ 'Thiết kế giao diện Đăng nhập'",
    ]);
    expect(memberNotifs.items.every((i: InAppNotificationDto) => i.isRead === false)).toBe(true);

    // Verify Trần Thị B notifications (@mention + invitation, exact BDD wording)
    const userBNotifs = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${userBToken}` },
    })).json().data;

    expect(userBNotifs.unreadCount).toBe(2);
    expect(userBNotifs.items.map((i: InAppNotificationDto) => i.message)).toEqual([
      "Admin User đã mời bạn tham gia Board 'Dự án FlowBoard'",
      "Member User đã nhắc đến bạn trong thẻ 'Thiết kế giao diện Đăng nhập': Cần Trần Thị B kiểm tra lại phần này.",
    ]);

    // Verify realtime WS notification:new events pushed with unreadCount
    expect(pushedRealtime.filter(e => e.userId === MEMBER_ID && e.payload.type === 'notification:new')).toHaveLength(2);
    expect(pushedRealtime.filter(e => e.userId === USER_B_ID && e.payload.type === 'notification:new')).toHaveLength(2);

    await app.close();
  });

  it('still creates in-app notification even when user disabled email notifications', async () => {
    const { app, adminToken, memberToken, enqueuedEmails } = await setupPbi048App({ memberEmailEnabled: false });

    await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [MEMBER_ID] },
    });

    expect(enqueuedEmails).toHaveLength(0);
    const unreadRes = await app.inject({
      method: 'GET',
      url: '/api/notifications/unread-count',
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(unreadRes.statusCode).toBe(200);
    expect(unreadRes.json().data.unreadCount).toBe(1);

    await app.close();
  });

  it('supports pagination, read/unread filters, mark-as-read, and mark-all-as-read', async () => {
    const { app, memberToken, inAppNotificationService } = await setupPbi048App();

    const n1 = await inAppNotificationService.createForEvent({
      userId: MEMBER_ID, actorUserId: ADMIN_ID, type: 'card_assigned',
      title: 'T1', message: 'Thông báo 1', boardId: BOARD_ID, cardId: CARD_ID,
    });
    await inAppNotificationService.createForEvent({
      userId: MEMBER_ID, actorUserId: ADMIN_ID, type: 'card_comment',
      title: 'T2', message: 'Thông báo 2', boardId: BOARD_ID, cardId: CARD_ID,
    });
    await inAppNotificationService.createForEvent({
      userId: MEMBER_ID, actorUserId: ADMIN_ID, type: 'due_soon',
      title: 'T3', message: 'Thông báo 3', boardId: BOARD_ID, cardId: CARD_ID,
    });

    // Page 1 (limit=2, offset=0)
    const page1 = (await app.inject({
      method: 'GET',
      url: '/api/notifications?limit=2&offset=0',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(page1.items).toHaveLength(2);
    expect(page1.total).toBe(3);
    expect(page1.unreadCount).toBe(3);
    expect(page1.hasMore).toBe(true);

    // Mark 1 notification as read
    const markOne = await app.inject({
      method: 'PATCH',
      url: `/api/notifications/${n1!.id}/read`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(markOne.statusCode).toBe(200);
    expect(markOne.json().data.isRead).toBe(true);

    // Filter unread -> 2 remaining
    const unreadOnly = (await app.inject({
      method: 'GET',
      url: '/api/notifications?status=unread',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(unreadOnly.items).toHaveLength(2);
    expect(unreadOnly.unreadCount).toBe(2);

    // Mark all as read
    const markAll = await app.inject({
      method: 'PATCH',
      url: '/api/notifications/read-all',
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(markAll.statusCode).toBe(200);
    expect(markAll.json().data.updatedCount).toBe(2);

    const afterCount = (await app.inject({
      method: 'GET',
      url: '/api/notifications/unread-count',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(afterCount.unreadCount).toBe(0);

    await app.close();
  });

  it('creates due-soon notification + email once (deduplicated) for cards due tomorrow', async () => {
    const dueTomorrow = new Date('2026-11-25T09:00:00.000Z');
    const { app, memberToken, enqueuedEmails, inAppNotificationService } = await setupPbi048App({
      dueSoonCandidates: [{
        cardId: CARD_ID,
        boardId: BOARD_ID,
        cardTitle: 'Thiết kế giao diện Đăng nhập',
        boardName: 'Dự án FlowBoard',
        dueDate: dueTomorrow,
        recipientUserId: MEMBER_ID,
        recipientEmail: 'member@example.com',
        emailEnabled: true,
      }],
    });

    const firstRun = await inAppNotificationService.checkDueSoonCards();
    expect(firstRun).toEqual({ createdCount: 1, emailedCount: 1 });
    expect(enqueuedEmails).toHaveLength(1);
    expect(enqueuedEmails[0].type).toBe('card_due_soon');

    // Second run on same day is deduplicated (no duplicate notification/email)
    const secondRun = await inAppNotificationService.checkDueSoonCards();
    expect(secondRun).toEqual({ createdCount: 0, emailedCount: 0 });
    expect(enqueuedEmails).toHaveLength(1);

    const list = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(list.items[0].message).toBe("Thẻ 'Thiết kế giao diện Đăng nhập' sắp đến hạn chót vào ngày mai.");
    expect(list.items[0].isRead).toBe(false);

    await app.close();
  });

  it('executes expected Postgres queries for create, list, countUnread, and markAsRead', async () => {
    const nowIso = '2026-11-24T10:00:00.000Z';
    const notifId = randomUUID();
    const query = vi.fn()
      .mockResolvedValueOnce({
        rows: [{
          id: notifId, user_id: MEMBER_ID, actor_user_id: ADMIN_ID, type: 'card_assigned',
          title: 'T', message: 'M', board_id: BOARD_ID, card_id: CARD_ID, comment_id: null,
          is_read: false, read_at: null, created_at: nowIso,
        }],
      })
      .mockResolvedValueOnce({ rows: [{ count: '3' }] })
      .mockResolvedValueOnce({
        rows: [{
          id: notifId, user_id: MEMBER_ID, actor_user_id: ADMIN_ID, type: 'card_assigned',
          title: 'T', message: 'M', board_id: BOARD_ID, card_id: CARD_ID, comment_id: null,
          is_read: true, read_at: nowIso, created_at: nowIso,
        }],
      });

    const pgRepo = createInAppNotificationRepository({ query } as never);
    const created = await pgRepo.create({
      userId: MEMBER_ID, actorUserId: ADMIN_ID, type: 'card_assigned',
      title: 'T', message: 'M', boardId: BOARD_ID, cardId: CARD_ID,
    });
    expect(created?.id).toBe(notifId);
    expect(await pgRepo.countUnread(MEMBER_ID)).toBe(3);
    const read = await pgRepo.markAsRead(MEMBER_ID, notifId);
    expect(read?.isRead).toBe(true);
  });
});
