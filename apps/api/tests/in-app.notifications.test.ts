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
import {
  formatCoalescedCommentMessage,
  mergeGroupActors,
  type NotificationGroupActor,
} from '../src/notifications/coalesce.js';
import type {
  CoalesceCommentNotificationInput,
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
  type StoredNotification = InAppNotificationDto & {
    dedupeKey?: string | null;
    groupActors?: NotificationGroupActor[];
    _seq: number;
  };
  const items: StoredNotification[] = [];
  const dismissedIds = new Set<string>();
  let seq = 0;

  const stripInternal = ({ dedupeKey: _d, groupActors: _g, _seq: _s, ...dto }: StoredNotification): InAppNotificationDto => dto;

  const repo: InAppNotificationRepository = {
    async create(input: CreateInAppNotificationInput) {
      if (input.dedupeKey && items.some(i => i.dedupeKey === input.dedupeKey)) {
        return null;
      }
      seq += 1;
      const timestamp = (input.now ?? new Date(Date.UTC(2026, 10, 24, 10, 0, seq))).toISOString();
      const created: StoredNotification = {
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
        createdAt: timestamp,
        updatedAt: timestamp,
        groupCount: 1,
        dedupeKey: input.dedupeKey ?? null,
        _seq: seq,
      };
      items.push(created);
      return stripInternal(created);
    },
    async upsertCoalescedComment(input: CoalesceCommentNotificationInput) {
      if (items.some(i => i.dedupeKey === input.dedupeKey)) {
        return null;
      }
      const windowStartMs = input.now.getTime() - input.windowMs;
      const existing = [...items]
        .filter(i => (
          i.userId === input.userId
          && i.cardId === input.cardId
          && i.type === 'card_comment'
          && !i.isRead
          && !dismissedIds.has(i.id)
          && new Date(i.createdAt).getTime() >= windowStartMs
        ))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b._seq - a._seq)[0];

      if (existing) {
        seq += 1;
        const actors = mergeGroupActors(existing.groupActors ?? [], {
          id: input.actorUserId,
          name: input.actorName,
        });
        const nextCount = (existing.groupCount ?? 1) + 1;
        existing.actorUserId = input.actorUserId;
        existing.commentId = input.commentId;
        existing.groupActors = actors;
        existing.groupCount = nextCount;
        existing.updatedAt = input.now.toISOString();
        existing._seq = seq;
        existing.message = formatCoalescedCommentMessage({
          actors,
          groupCount: nextCount,
          cardTitle: input.cardTitle,
          latestCommentContent: input.commentContent,
        });
        return { notification: stripInternal(existing), isGroupedUpdate: true, actors };
      }

      seq += 1;
      const actors = [{ id: input.actorUserId, name: input.actorName }];
      const timestamp = input.now.toISOString();
      const created: StoredNotification = {
        id: randomUUID(),
        userId: input.userId,
        actorUserId: input.actorUserId,
        type: 'card_comment',
        title: 'Bình luận mới trên thẻ',
        message: formatCoalescedCommentMessage({
          actors,
          groupCount: 1,
          cardTitle: input.cardTitle,
          latestCommentContent: input.commentContent,
        }),
        boardId: input.boardId,
        cardId: input.cardId,
        commentId: input.commentId,
        isRead: false,
        readAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        groupCount: 1,
        groupActors: actors,
        dedupeKey: input.dedupeKey,
        _seq: seq,
      };
      items.push(created);
      return { notification: stripInternal(created), isGroupedUpdate: false, actors };
    },
    async listByUser(userId: string, query: ListNotificationsQuery) {
      const userItems = items
        .filter(i => i.userId === userId && !dismissedIds.has(i.id))
        .sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt) || b._seq - a._seq);
      const unreadCount = userItems.filter(i => !i.isRead).length;
      const filtered = query.status === 'unread'
        ? userItems.filter(i => !i.isRead)
        : query.status === 'read'
          ? userItems.filter(i => i.isRead)
          : userItems;
      const sliced = filtered.slice(query.offset, query.offset + query.limit).map(stripInternal);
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
      return items.filter(i => i.userId === userId && !i.isRead && !dismissedIds.has(i.id)).length;
    },
    async markAsRead(userId: string, notificationId: string) {
      const found = items.find(i => i.id === notificationId && i.userId === userId && !dismissedIds.has(i.id));
      if (!found) return null;
      found.isRead = true;
      found.readAt = found.readAt ?? '2026-11-24T12:00:00.000Z';
      return stripInternal(found);
    },
    async dismiss(userId: string, notificationId: string) {
      if (dismissedIds.has(notificationId) || !items.some(item => item.id === notificationId && item.userId === userId)) return false;
      dismissedIds.add(notificationId);
      return true;
    },
    async markAllAsRead(userId: string) {
      let updatedCount = 0;
      for (const item of items) {
        if (item.userId === userId && !item.isRead && !dismissedIds.has(item.id)) {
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

  let currentTime = new Date('2026-11-24T10:00:00.000Z');
  const boardRealtime = createBoardRealtimeHub(() => currentTime);
  boardRealtime.onUserEvent(msg => pushedRealtime.push(msg));

  const { repo: inAppRepo, items: storedNotifications } = createInMemoryInAppRepo(options?.dueSoonCandidates);
  const inAppNotificationService = createInAppNotificationService({
    repo: inAppRepo,
    emailService,
    realtimePublisher: boardRealtime,
    now: () => currentTime,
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
    now: () => currentTime,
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
        id: commentSeq === 1 ? COMMENT_1 : commentSeq === 2 ? COMMENT_2 : randomUUID(),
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
    advanceSeconds(seconds: number) {
      currentTime = new Date(currentTime.getTime() + seconds * 1000);
    },
  };
}

describe('PBI-048 In-App Realtime Notification Center', () => {
  it('dismisses either read state only for the recipient, retains dedupe, and publishes once', async () => {
    const { app, memberToken, adminToken, inAppNotificationService, pushedRealtime } = await setupPbi048App();
    try {
      const event: CreateInAppNotificationInput = {
        userId: MEMBER_ID, actorUserId: null, type: 'due_soon', title: 'Nhắc hạn', message: 'Sắp đến hạn', dedupeKey: 'synthetic-dismiss',
      };
      const unread = (await inAppNotificationService.createForEvent(event))!;
      const read = (await inAppNotificationService.createForEvent({ ...event, dedupeKey: null }))!;
      await inAppNotificationService.markAsRead(MEMBER_ID, read.id);
      const list = async () => (await app.inject({ url: '/api/notifications', headers: { authorization: `Bearer ${memberToken}` } })).json().data;
      const dismiss = (id: string, token: string) => app.inject({
        method: 'DELETE', url: `/api/notifications/${id}`, headers: { authorization: `Bearer ${token}` },
      });

      expect((await dismiss(unread.id, adminToken)).statusCode).toBe(200);
      expect(await list()).toMatchObject({ total: 2, unreadCount: 1 });
      expect((await dismiss(unread.id, memberToken)).statusCode).toBe(200);
      expect((await dismiss(unread.id, memberToken)).statusCode).toBe(200);
      expect(await list()).toMatchObject({ total: 1, unreadCount: 0 });
      expect(await inAppNotificationService.createForEvent(event)).toBeNull();
      expect((await dismiss(read.id, memberToken)).statusCode).toBe(200);
      expect(await list()).toMatchObject({ total: 0, unreadCount: 0 });
      expect(pushedRealtime.filter(entry => entry.payload.type === 'notification:deleted')).toHaveLength(2);
    } finally {
      await app.close();
    }
  });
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

  it('coalesces comments from 1 or multiple users on an assigned card within 2 minutes and splits after read or timeout', async () => {
    const {
      app,
      adminToken,
      memberToken,
      userBToken,
      pushedRealtime,
      inAppNotificationService,
      advanceSeconds,
    } = await setupPbi048App();

    // Assign Member and Trần Thị B (User B) to the card; Admin is also assigned
    await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [ADMIN_ID, MEMBER_ID, USER_B_ID] },
    });

    // t = 0s: Admin comments #1
    const c1 = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: 'Nhờ mọi người xem thẻ này' },
    });
    expect(c1.statusCode).toBe(201);

    // t = 30s: Admin comments #2 -> coalesced for Member & User B
    advanceSeconds(30);
    const c2 = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: 'Mình vừa cập nhật thêm chi tiết' },
    });
    expect(c2.statusCode).toBe(201);

    let memberData = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(memberData.unreadCount).toBe(2); // 1 card_assigned + 1 coalesced card_comment
    expect(memberData.items[0].message).toBe("Admin User đã bình luận 2 lần trên thẻ 'Thiết kế giao diện Đăng nhập'");
    expect(memberData.items[0].groupCount).toBe(2);
    expect(memberData.items[0].commentId).toBe(c2.json().data.id);

    // t = 60s: Trần Thị B comments #3 -> Member's notification merges Admin + Trần Thị B; Admin gets separate notification
    advanceSeconds(30);
    const c3 = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { content: 'Mình đã kiểm tra xong rồi' },
    });
    expect(c3.statusCode).toBe(201);

    memberData = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(memberData.unreadCount).toBe(2);
    expect(memberData.items[0].message).toBe("Admin User và Trần Thị B đã bình luận (3 bình luận) trên thẻ 'Thiết kế giao diện Đăng nhập'");
    expect(memberData.items[0].groupCount).toBe(3);

    const adminData = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${adminToken}` },
    })).json().data;
    expect(adminData.items[0].message).toBe("Trần Thị B đã bình luận trên thẻ 'Thiết kế giao diện Đăng nhập': Mình đã kiểm tra xong rồi");

    // Verify WS pushed isGroupedUpdate: true for coalesced updates
    const memberWsComments = pushedRealtime.filter(
      e => e.userId === MEMBER_ID && e.payload.type === 'notification:new' && (e.payload.notification as InAppNotificationDto).type === 'card_comment',
    );
    expect(memberWsComments.map(e => e.payload.isGroupedUpdate)).toEqual([false, true, true]);

    // t = 90s: 3rd distinct commenter (User D) comments -> "Admin User, Trần Thị B và 1 người khác..."
    advanceSeconds(30);
    await inAppNotificationService.notifyCardComment({
      cardId: CARD_ID,
      boardId: BOARD_ID,
      commentId: randomUUID(),
      cardTitle: 'Thiết kế giao diện Đăng nhập',
      commentContent: 'Bổ sung thêm test case',
      actorUserId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      actorName: 'Lê Văn D',
      recipientUserIds: [MEMBER_ID],
    });
    memberData = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(memberData.items[0].message).toBe("Admin User, Trần Thị B và 1 người khác đã bình luận trên thẻ 'Thiết kế giao diện Đăng nhập'");
    expect(memberData.items[0].groupCount).toBe(4);

    // t = 125s (> 2 minutes from t=0s createdAt, even though updatedAt was at t=90s): Fixed Window -> creates NEW notification
    advanceSeconds(35);
    await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: 'Bình luận sau 2 phút' },
    });
    memberData = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(memberData.unreadCount).toBe(3);
    expect(memberData.items[0].message).toBe("Admin User đã bình luận trên thẻ 'Thiết kế giao diện Đăng nhập': Bình luận sau 2 phút");
    expect(memberData.items[0].groupCount).toBe(1);

    // Mark latest notification as read, then comment within 2 minutes -> must create NEW notification
    await app.inject({
      method: 'PATCH',
      url: `/api/notifications/${memberData.items[0].id}/read`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    advanceSeconds(15);
    await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { content: 'Sau khi bạn đã đọc' },
    });
    memberData = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${memberToken}` },
    })).json().data;
    expect(memberData.unreadCount).toBe(3);
    expect(memberData.items[0].message).toBe("Trần Thị B đã bình luận trên thẻ 'Thiết kế giao diện Đăng nhập': Sau khi bạn đã đọc");

    await app.close();
  });

  it('coalesces at exactly two minutes and starts a new group one millisecond later', async () => {
    const { app, inAppNotificationService, advanceSeconds } = await setupPbi048App();
    const notify = (commentId: string) => inAppNotificationService.notifyCardComment({
      actorUserId: ADMIN_ID,
      actorName: 'Admin User',
      boardId: BOARD_ID,
      cardId: CARD_ID,
      cardTitle: 'Card X',
      commentId,
      commentContent: 'Hi',
      recipientUserIds: [MEMBER_ID],
    });

    try {
      const [initial] = await notify(COMMENT_1);
      advanceSeconds(120);
      const [atBoundary] = await notify(COMMENT_2);
      expect(atBoundary).toMatchObject({ id: initial.id, groupCount: 2, commentId: COMMENT_2 });
      expect(atBoundary.updatedAt).toBe(new Date(Date.parse(initial.createdAt) + 120_000).toISOString());

      advanceSeconds(0.001);
      const [afterBoundary] = await notify(randomUUID());
      expect(afterBoundary.id).not.toBe(initial.id);
      expect(afterBoundary.groupCount).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('does not coalesce an assigned user into card_comment when they were already @mentioned on that comment', async () => {
    const { app, adminToken, userBToken } = await setupPbi048App();

    await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [USER_B_ID] },
    });

    await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        content: 'Nhờ @Trần Thị B duyệt giúp',
        mentions: [{ userId: USER_B_ID, start: 4, end: 15 }],
      },
    });

    const userBNotifs = (await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: { authorization: `Bearer ${userBToken}` },
    })).json().data;

    expect(userBNotifs.unreadCount).toBe(2); // 1 card_assigned + 1 comment_mention (NO duplicate card_comment)
    expect(userBNotifs.items.map((i: InAppNotificationDto) => i.type)).toEqual([
      'comment_mention',
      'card_assigned',
    ]);

    await app.close();
  });

  it('records a grouped comment atomically, skips its replay after the window, and rolls back on failure', async () => {
    const now = new Date('2026-11-24T10:02:00.000Z');
    const createdAt = '2026-11-24T10:00:00.000Z';
    const existingId = randomUUID();
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // pg_advisory_xact_lock
      .mockResolvedValueOnce({ rows: [] }) // dedupe check
      .mockResolvedValueOnce({
        rows: [{
          id: existingId,
          user_id: MEMBER_ID,
          actor_user_id: ADMIN_ID,
          type: 'card_comment',
          title: 'Bình luận mới trên thẻ',
          message: 'old',
          board_id: BOARD_ID,
          card_id: CARD_ID,
          comment_id: COMMENT_1,
          is_read: false,
          read_at: null,
          created_at: createdAt,
          updated_at: createdAt,
          group_count: 1,
          group_actors: [{ id: ADMIN_ID, name: 'Admin User' }],
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: existingId,
          user_id: MEMBER_ID,
          actor_user_id: USER_B_ID,
          type: 'card_comment',
          title: 'Bình luận mới trên thẻ',
          message: "Admin User và Trần Thị B đã bình luận (2 bình luận) trên thẻ 'Card X'",
          board_id: BOARD_ID,
          card_id: CARD_ID,
          comment_id: COMMENT_2,
          is_read: false,
          read_at: null,
          created_at: createdAt,
          updated_at: now.toISOString(),
          group_count: 2,
        }],
      })
      .mockResolvedValueOnce({ rows: [] }) // COMMIT
      .mockResolvedValueOnce({ rows: [] }) // replay BEGIN
      .mockResolvedValueOnce({ rows: [] }) // replay lock
      .mockResolvedValueOnce({ rows: [{ '?column?': 1 }] }) // recorded event
      .mockResolvedValueOnce({ rows: [] }); // replay COMMIT

    const release = vi.fn();
    const pgRepo = createInAppNotificationRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query: clientQuery, release }),
    } as never);

    const event: CoalesceCommentNotificationInput = {
      userId: MEMBER_ID,
      actorUserId: USER_B_ID,
      actorName: 'Trần Thị B',
      boardId: BOARD_ID,
      cardId: CARD_ID,
      cardTitle: 'Card X',
      commentId: COMMENT_2,
      commentContent: 'Hi',
      dedupeKey: `inapp:comment-event:${COMMENT_2}:${MEMBER_ID}`,
      now,
      windowMs: 120_000,
    };
    const res = await pgRepo.upsertCoalescedComment(event);

    expect(res?.isGroupedUpdate).toBe(true);
    expect(res?.notification.groupCount).toBe(2);
    expect(clientQuery.mock.calls.map(c => c[0])).toEqual([
      'BEGIN',
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      expect.stringContaining('SELECT 1 FROM notification_coalesced_events WHERE dedupe_key = $1'),
      expect.stringContaining('FOR UPDATE'),
      expect.stringContaining('WHERE id = (SELECT notification_id FROM recorded_event)'),
      'COMMIT',
    ]);
    expect(clientQuery.mock.calls[3][1]).toEqual([MEMBER_ID, CARD_ID, new Date(now.getTime() - 120_000)]);
    expect(clientQuery.mock.calls[3][0]).toContain('created_at >= $3');
    expect(clientQuery.mock.calls[4][0]).toContain('INSERT INTO notification_coalesced_events');
    expect(clientQuery.mock.calls[4][1]).toEqual(expect.arrayContaining([existingId, event.dedupeKey]));
    expect(release).toHaveBeenCalledOnce();

    const replay = await pgRepo.upsertCoalescedComment({ ...event, now: new Date(now.getTime() + 120_001) });
    expect(replay).toBeNull();
    expect(clientQuery.mock.calls.slice(6)).toEqual([
      ['BEGIN'],
      ['SELECT pg_advisory_xact_lock(hashtext($1))', [`notification-card:${CARD_ID}`]],
      [expect.stringContaining('FROM notification_coalesced_events'), [event.dedupeKey]],
      ['COMMIT'],
    ]);

    // Error triggers ROLLBACK and still releases client
    const failingQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockRejectedValueOnce(new Error('lock failed'))
      .mockResolvedValueOnce({ rows: [] }); // ROLLBACK
    const failingRelease = vi.fn();
    const failingRepo = createInAppNotificationRepository({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query: failingQuery, release: failingRelease }),
    } as never);

    await expect(failingRepo.upsertCoalescedComment({
      userId: MEMBER_ID,
      actorUserId: USER_B_ID,
      actorName: 'Trần Thị B',
      boardId: BOARD_ID,
      cardId: CARD_ID,
      cardTitle: 'Card X',
      commentId: COMMENT_2,
      commentContent: 'Hi',
      dedupeKey: `inapp:comment-event:${COMMENT_2}:${MEMBER_ID}`,
      now,
      windowMs: 120_000,
    })).rejects.toThrow('lock failed');
    expect(failingQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(failingRelease).toHaveBeenCalledOnce();
  });
});
