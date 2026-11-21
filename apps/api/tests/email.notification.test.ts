import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { readEmailConfig } from '../src/email/config.js';
import type { EmailCommand, EmailJob, EmailMessage, EmailQueue, EmailSender, EmailService, JobResult } from '../src/email/contracts.js';
import { createEmailService } from '../src/email/service.js';
import { renderEmail } from '../src/email/templates.js';
import { EmailWorker } from '../src/email/worker.js';
import type {
  CardNotificationContext,
  EmailNotificationPreferencesDto,
  EmailNotificationRepository,
  UpdateEmailNotificationPreferencesInput,
} from '../src/email-notifications/contracts.js';
import { createEmailNotificationRepository } from '../src/email-notifications/repository.js';
import { createEmailNotificationService } from '../src/email-notifications/service.js';
import type { CardAssigneeRepository } from '../src/cards/card.assignees.contracts.js';
import type { CommentRepository } from '../src/comments/comment.contracts.js';
import type { Passwords } from '../src/password.js';
import { MemoryRepository, config as testConfig, fixtureUser, origin } from './helpers.js';

const BOARD_ID = '11111111-1111-4111-8111-111111111111';
const CARD_ID = '22222222-2222-4222-8222-222222222222';
const COMMENT_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEMBER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const BASE_EMAIL_ENV = {
  NODE_ENV: 'test',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  MAIL_FROM: 'noreply@flowboard.local',
  EMAIL_APP_URL: 'https://app.flowboard.test',
  EMAIL_PAYLOAD_KEY: Buffer.alloc(32, 7).toString('base64'),
  MAIL_QUEUE_MAX_ATTEMPTS: '3',
  MAIL_QUEUE_BASE_DELAY_MS: '100',
  MAIL_QUEUE_MAX_DELAY_MS: '1000',
};

function createInMemoryNotificationHarness() {
  const users = new Map<string, { userId: string; email: string; fullName: string }>([
    [ADMIN_ID, { userId: ADMIN_ID, email: 'admin@example.com', fullName: 'Admin User' }],
    [MEMBER_ID, { userId: MEMBER_ID, email: 'member@example.com', fullName: 'Member User' }],
  ]);
  const boardMembers = new Set<string>([ADMIN_ID, MEMBER_ID]);
  const cardAssignees = new Set<string>();
  const prefs = new Map<string, EmailNotificationPreferencesDto>();
  const cardState = {
    exists: true,
    archived: false,
    title: 'Thiết kế giao diện Đăng nhập',
    boardName: 'Dự án FlowBoard',
  };

  const getPref = (userId: string): EmailNotificationPreferencesDto =>
    prefs.get(userId) ?? {
      cardAssigned: true,
      cardComment: true,
      commentMention: true,
      updatedAt: null,
    };

  const repo: EmailNotificationRepository = {
    async getPreferences(userId) {
      return { ...getPref(userId) };
    },
    async updatePreferences(userId, input: UpdateEmailNotificationPreferencesInput) {
      const current = getPref(userId);
      const next: EmailNotificationPreferencesDto = {
        cardAssigned: input.cardAssigned ?? current.cardAssigned,
        cardComment: input.cardComment ?? current.cardComment,
        commentMention: input.commentMention ?? current.commentMention,
        updatedAt: new Date('2026-11-20T12:00:00.000Z').toISOString(),
      };
      prefs.set(userId, next);
      return { ...next };
    },
    async findCardAssignedContext(cardId, assignedUserIds, actorUserId): Promise<CardNotificationContext | null> {
      if (!cardState.exists || cardState.archived || cardId !== CARD_ID) return null;
      const actor = users.get(actorUserId);
      const recipients = [...new Set(assignedUserIds)]
        .filter(id => id !== actorUserId && boardMembers.has(id) && getPref(id).cardAssigned)
        .map(id => users.get(id)!)
        .filter(Boolean);
      return {
        cardId,
        boardId: BOARD_ID,
        cardTitle: cardState.title,
        boardName: cardState.boardName,
        actorName: actor?.fullName ?? 'Admin User',
        recipients,
      };
    },
    async findCardCommentContext(cardId, actorUserId): Promise<CardNotificationContext | null> {
      if (!cardState.exists || cardState.archived || cardId !== CARD_ID) return null;
      const actor = users.get(actorUserId);
      const recipients = [...cardAssignees]
        .filter(id => id !== actorUserId && boardMembers.has(id) && getPref(id).cardComment)
        .map(id => users.get(id)!)
        .filter(Boolean);
      return {
        cardId,
        boardId: BOARD_ID,
        cardTitle: cardState.title,
        boardName: cardState.boardName,
        actorName: actor?.fullName ?? 'Admin User',
        recipients,
      };
    },
    async findCommentMentionContext(cardId, mentionedUserIds, actorUserId): Promise<CardNotificationContext | null> {
      if (!cardState.exists || cardState.archived || cardId !== CARD_ID) return null;
      const actor = users.get(actorUserId);
      const recipients = [...new Set(mentionedUserIds)]
        .filter(id => id !== actorUserId && boardMembers.has(id) && getPref(id).commentMention)
        .map(id => users.get(id)!)
        .filter(Boolean);
      return {
        cardId,
        boardId: BOARD_ID,
        cardTitle: cardState.title,
        boardName: cardState.boardName,
        actorName: actor?.fullName ?? 'Admin User',
        recipients,
      };
    },
    async canDeliverNotification(command) {
      if (command.type !== 'card_assigned' && command.type !== 'card_comment' && command.type !== 'comment_mention') {
        return { allow: true };
      }
      if (!cardState.exists || cardState.archived) {
        return { allow: false, code: 'CARD_UNAVAILABLE' };
      }
      if (!boardMembers.has(command.recipientUserId)) {
        return { allow: false, code: 'RECIPIENT_NOT_MEMBER' };
      }
      const pref = getPref(command.recipientUserId);
      if (command.type === 'card_assigned' && !pref.cardAssigned) {
        return { allow: false, code: 'PREFERENCE_DISABLED' };
      }
      if (command.type === 'card_comment' && !pref.cardComment) {
        return { allow: false, code: 'PREFERENCE_DISABLED' };
      }
      if (command.type === 'comment_mention' && !pref.commentMention) {
        return { allow: false, code: 'PREFERENCE_DISABLED' };
      }
      return { allow: true };
    },
  };

  return { repo, boardMembers, cardAssignees, cardState };
}

function createInMemoryQueue(getNow: () => Date) {
  const jobs: Array<EmailJob & { nextAttemptAt?: Date }> = [];
  const results: Array<{ jobId: string; result: JobResult }> = [];
  const queue: EmailQueue = {
    async enqueue(job) {
      jobs.push({
        ...job,
        status: 'pending',
        attempts: 0,
        lockedBy: null,
      });
      return job.id;
    },
    async claim(owner) {
      const current = getNow().getTime();
      const next = jobs.find(j => j.status === 'pending' && (!j.nextAttemptAt || j.nextAttemptAt.getTime() <= current));
      if (!next) return null;
      next.status = 'processing';
      next.attempts += 1;
      next.lockedBy = owner;
      return { ...next };
    },
    async finish(job, result) {
      const target = jobs.find(j => j.id === job.id);
      if (!target) return false;
      target.status = result.status;
      target.lockedBy = null;
      target.nextAttemptAt = result.nextAttemptAt;
      if (result.status !== 'pending') target.payloadCiphertext = null;
      results.push({ jobId: job.id, result });
      return true;
    },
    async maintain() {
      return { expired: 0, recovered: 0, deleted: 0 };
    },
  };
  return { queue, jobs, results };
}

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

async function setupApp(options?: { failEnqueue?: boolean }) {
  const passwords = createFastPasswords();
  const adminUser = {
    ...fixtureUser(await passwords.hash('AdminPass@123')),
    id: ADMIN_ID,
    email: 'admin@example.com',
    fullName: 'Admin User',
  };
  const memberUser = {
    ...fixtureUser(await passwords.hash('MemberPass@123')),
    id: MEMBER_ID,
    email: 'member@example.com',
    fullName: 'Member User',
  };
  const authRepo = new MemoryRepository();
  authRepo.users.set(adminUser.id, adminUser);
  authRepo.users.set(memberUser.id, memberUser);
  const harness = createInMemoryNotificationHarness();
  const enqueued: EmailCommand[] = [];
  const logs: Record<string, unknown>[] = [];

  const emailService: EmailService = {
    async enqueue(command) {
      if (options?.failEnqueue) {
        throw new Error('SMTP queue unavailable (500)');
      }
      enqueued.push(command);
      return { jobId: `job-${enqueued.length}`, status: 'accepted' };
    },
  };

  const emailNotificationService = createEmailNotificationService({
    repo: harness.repo,
    emailService,
    now: () => new Date('2026-11-20T10:00:00.000Z'),
    log: event => logs.push(event),
  });

  const cardAssigneeRepo: CardAssigneeRepository = {
    async getAssignableMembers() {
      return [];
    },
    async getCardAssignees() {
      return [];
    },
    async assignMembers(cardId, userIds) {
      for (const id of userIds) harness.cardAssignees.add(id);
      return { cardId, assignees: [] };
    },
    async unassignMember(cardId, userId) {
      harness.cardAssignees.delete(userId);
      return { cardId, assignees: [] };
    },
  };

  const commentRepo: CommentRepository = {
    async getCardComments() {
      return [];
    },
    async createComment(cardId, content, callerId) {
      return {
        id: COMMENT_ID,
        cardId,
        content,
        isEdited: false,
        createdAt: '2026-11-20T10:05:00.000Z',
        updatedAt: '2026-11-20T10:05:00.000Z',
        author: {
          id: callerId,
          fullName: callerId === ADMIN_ID ? 'Admin User' : 'Member User',
          email: callerId === ADMIN_ID ? 'admin@example.com' : 'member@example.com',
          avatarUrl: null,
          initials: callerId === ADMIN_ID ? 'AU' : 'MU',
        },
      };
    },
    async updateComment() {
      throw new Error('not used');
    },
    async deleteComment() {
      throw new Error('not used');
    },
  };

  const app = await buildApp({
    config: testConfig(),
    repo: authRepo,
    passwords,
    cardAssigneeRepo,
    commentRepo,
    emailNotificationService,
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
  const adminToken = await loginAs('admin@example.com', 'AdminPass@123');
  const memberToken = await loginAs('member@example.com', 'MemberPass@123');

  return { app, adminToken, memberToken, harness, enqueued, logs };
}

describe('PBI-050 Email Notifications', () => {
  it('sends Vietnamese assignment email with exact subject, board/card info, action link and excludes actor', async () => {
    const { app, adminToken, enqueued } = await setupApp();

    const res = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [ADMIN_ID, MEMBER_ID] },
    });

    expect(res.statusCode).toBe(200);
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0].type).toBe('card_assigned');
    expect(enqueued[0].recipient).toBe('member@example.com');

    const rendered = renderEmail(enqueued[0], 'https://app.flowboard.test');
    expect(rendered.subject).toBe("[FlowBoard] Bạn đã được gán vào thẻ 'Thiết kế giao diện Đăng nhập'");
    expect(rendered.html).toContain('Thiết kế giao diện Đăng nhập');
    expect(rendered.html).toContain('Dự án FlowBoard');
    expect(rendered.html).toContain('Xem thẻ');
    expect(rendered.html).toContain('rel="noopener noreferrer"');
    expect(rendered.actionUrl).toBe(
      `https://app.flowboard.test/boards/${BOARD_ID}?cardId=${CARD_ID}&ref=email_notification`,
    );

    await app.close();
  });

  it('sends comment notification email to card assignees, excludes self-comments, and respects disabled preferences', async () => {
    const { app, adminToken, memberToken, harness, enqueued } = await setupApp();
    harness.cardAssignees.add(MEMBER_ID);
    harness.cardAssignees.add(ADMIN_ID);

    // Admin comments -> Member receives email, Admin does not.
    const res1 = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: 'Bạn đã xem qua phần mô tả mới chưa?' },
    });
    expect(res1.statusCode).toBe(201);
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0].type).toBe('card_comment');
    expect(enqueued[0].recipient).toBe('member@example.com');

    const rendered = renderEmail(enqueued[0], 'https://app.flowboard.test');
    expect(rendered.subject).toBe("[FlowBoard] Bình luận mới trên thẻ 'Thiết kế giao diện Đăng nhập'");
    expect(rendered.html).toContain('Bạn đã xem qua phần mô tả mới chưa?');
    expect(rendered.html).toContain('Admin User');
    expect(rendered.html).toContain('Dự án FlowBoard');
    expect(rendered.html).toContain('rel="noopener noreferrer"');
    expect(rendered.actionUrl).toContain('ref=email_notification');

    // Member self-comments when only Member is assigned -> no email sent.
    harness.cardAssignees.delete(ADMIN_ID);
    enqueued.length = 0;
    const res2 = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { content: 'Mình sẽ bắt đầu làm phần này.' },
    });
    expect(res2.statusCode).toBe(201);
    expect(enqueued).toHaveLength(0);

    // Admin disables cardComment preference -> Member comments -> no email sent to Admin.
    harness.cardAssignees.add(ADMIN_ID);
    const patchAdmin = await app.inject({
      method: 'PATCH',
      url: '/api/users/me/notification-settings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { cardComment: false },
    });
    expect(patchAdmin.statusCode).toBe(200);
    expect(patchAdmin.json().data.cardComment).toBe(false);

    const res3 = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { content: 'Nhớ review nhé!' },
    });
    expect(res3.statusCode).toBe(201);
    expect(enqueued).toHaveLength(0);

    await app.close();
  });

  it('allows user to read default preferences and toggle cardAssigned with immediate effect', async () => {
    const { app, adminToken, memberToken, enqueued } = await setupApp();

    const getRes = await app.inject({
      method: 'GET',
      url: '/api/users/me/notification-settings',
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data).toMatchObject({
      cardAssigned: true,
      cardComment: true,
      commentMention: true,
    });

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/users/me/email-notifications',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { cardAssigned: false },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.cardAssigned).toBe(false);

    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [MEMBER_ID] },
    });
    expect(assignRes.statusCode).toBe(200);
    expect(enqueued).toHaveLength(0);

    await app.close();
  });

  it('suppresses queued notification emails at send time when card is archived/deleted or user leaves board, and retries on SMTP 500', async () => {
    const config = readEmailConfig(BASE_EMAIL_ENV);
    const harness = createInMemoryNotificationHarness();
    let currentTime = new Date('2026-11-20T10:01:00.000Z');
    const { queue, results } = createInMemoryQueue(() => currentTime);
    const emailService = createEmailService(queue, config, undefined, () => new Date('2026-11-20T10:00:00.000Z'));
    const sent: EmailMessage[] = [];
    let smtpShouldFail = false;

    const sender: EmailSender = {
      async send(msg) {
        if (smtpShouldFail) {
          const err = Object.assign(new Error('Temporary SMTP 421 error'), { responseCode: 421 });
          throw err;
        }
        sent.push(msg);
      },
      close() {},
    };

    const worker = new EmailWorker(
      queue,
      sender,
      config,
      undefined,
      () => currentTime,
      () => 0.5,
      harness.repo.canDeliverNotification,
    );

    const makeAssignCommand = (key: string): EmailCommand => ({
      type: 'card_assigned',
      token: key,
      recipient: 'member@example.com',
      expiresAt: new Date('2026-11-20T11:00:00.000Z'),
      idempotencyKey: key,
      cardId: CARD_ID,
      boardId: BOARD_ID,
      recipientUserId: MEMBER_ID,
      cardTitle: 'Thiết kế giao diện Đăng nhập',
      boardName: 'Dự án FlowBoard',
      actorName: 'Admin User',
    });

    // 1. Card archived before send -> suppressed with CARD_UNAVAILABLE.
    await emailService.enqueue(makeAssignCommand('notif:archived-card'));
    harness.cardState.archived = true;
    await worker.runOnce();
    expect(sent).toHaveLength(0);
    expect(results.at(-1)?.result).toEqual({ status: 'failed', code: 'CARD_UNAVAILABLE' });

    // 2. Recipient leaves board before send -> suppressed with RECIPIENT_NOT_MEMBER.
    harness.cardState.archived = false;
    await emailService.enqueue(makeAssignCommand('notif:left-board'));
    harness.boardMembers.delete(MEMBER_ID);
    await worker.runOnce();
    expect(sent).toHaveLength(0);
    expect(results.at(-1)?.result).toEqual({ status: 'failed', code: 'RECIPIENT_NOT_MEMBER' });

    // 3. Recipient still member & card active, SMTP fails temporarily -> scheduled for retry (pending).
    harness.boardMembers.add(MEMBER_ID);
    smtpShouldFail = true;
    await emailService.enqueue(makeAssignCommand('notif:smtp-retry'));
    await worker.runOnce();
    expect(sent).toHaveLength(0);
    expect(results.at(-1)?.result.status).toBe('pending');
    expect(results.at(-1)?.result.nextAttemptAt).toBeInstanceOf(Date);

    // 4. Retry succeeds when SMTP recovers after retry delay.
    smtpShouldFail = false;
    currentTime = new Date(currentTime.getTime() + 5000);
    await worker.runOnce();
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("[FlowBoard] Bạn đã được gán vào thẻ 'Thiết kế giao diện Đăng nhập'");
  });

  it('keeps primary assign/comment actions succeeding and logs error when EmailService fails', async () => {
    const { app, adminToken, harness, logs } = await setupApp({ failEnqueue: true });
    harness.cardAssignees.add(MEMBER_ID);

    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [MEMBER_ID] },
    });
    expect(assignRes.statusCode).toBe(200);

    const commentRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_ID}/comments`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: 'Comment vẫn lưu bình thường dù email lỗi' },
    });
    expect(commentRes.statusCode).toBe(201);
    expect(logs.filter(l => l.event === 'email_notification_enqueue_failed')).toHaveLength(2);

    await app.close();
  });

  it('executes expected Postgres queries for preferences and delivery guard', async () => {
    const query = vi.fn()
      // getPreferences -> empty row -> defaults to true
      .mockResolvedValueOnce({ rows: [] })
      // updatePreferences -> upsert returning updated row
      .mockResolvedValueOnce({
        rows: [{
          card_assigned: false,
          card_comment: true,
          comment_mention: true,
          updated_at: new Date('2026-11-20T12:00:00.000Z'),
        }],
      })
      // canDeliverNotification -> card archived
      .mockResolvedValueOnce({
        rows: [{ board_id: BOARD_ID, card_archived: true, list_archived: false, board_archived: false }],
      });

    const pgRepo = createEmailNotificationRepository({ query } as never);

    const defaults = await pgRepo.getPreferences(MEMBER_ID);
    expect(defaults).toEqual({
      cardAssigned: true,
      cardComment: true,
      commentMention: true,
      updatedAt: null,
    });

    const updated = await pgRepo.updatePreferences(MEMBER_ID, { cardAssigned: false });
    expect(updated.cardAssigned).toBe(false);
    expect(updated.cardComment).toBe(true);

    const guard = await pgRepo.canDeliverNotification({
      type: 'card_assigned',
      token: 'pg-check-token',
      recipient: 'member@example.com',
      expiresAt: new Date('2026-11-20T13:00:00.000Z'),
      idempotencyKey: 'notif:pg-check',
      cardId: CARD_ID,
      boardId: BOARD_ID,
      recipientUserId: MEMBER_ID,
      cardTitle: 'Thẻ A',
      boardName: 'Board A',
      actorName: 'Admin',
    });
    expect(guard).toEqual({ allow: false, code: 'CARD_UNAVAILABLE' });
  });
});
