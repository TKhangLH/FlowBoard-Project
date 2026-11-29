import type { EmailService } from '../email/contracts.js';
import type { PushNotificationService } from '../push/contracts.js';
import type {
  CreateInAppNotificationInput,
  InAppNotificationDto,
  InAppNotificationRepository,
  InAppNotificationService,
  ListNotificationsQuery,
  ListNotificationsResult,
} from './contracts.js';

export const DUE_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;
export const COMMENT_COALESCE_WINDOW_MS = 2 * 60 * 1000;
const DUE_SOON_EMAIL_TTL_MS = 60 * 60 * 1000;

export interface InAppNotificationPublisher {
  notifyUser(userId: string, payload: Record<string, unknown>): void;
}

export interface CreateInAppNotificationServiceOptions {
  repo: InAppNotificationRepository;
  emailService?: EmailService;
  realtimePublisher?: InAppNotificationPublisher;
  pushNotifications?: Pick<PushNotificationService, 'notify'>;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
}

function cleanMentionPreview(content: string): string {
  return content.replace(/(^|\s)@(?=\S)/g, '$1').trim();
}

function formatDueDateVi(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export function createInAppNotificationService({
  repo,
  emailService,
  realtimePublisher,
  pushNotifications,
  now = () => new Date(),
  log = () => {},
}: CreateInAppNotificationServiceOptions): InAppNotificationService {
  const pushRealtime = async (notification: InAppNotificationDto, isGroupedUpdate = false) => {
    if (!realtimePublisher) return;
    try {
      const unreadCount = await repo.countUnread(notification.userId);
      realtimePublisher.notifyUser(notification.userId, {
        type: 'notification:new',
        notification,
        unreadCount,
        isGroupedUpdate,
        timestamp: now().toISOString(),
      });
    } catch (error) {
      log({
        event: 'in_app_notification_push_failed',
        notificationId: notification.id,
        error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
      });
    }
  };

  const createAndPush = async (input: CreateInAppNotificationInput): Promise<InAppNotificationDto | null> => {
    if (input.actorUserId && input.userId === input.actorUserId) {
      return null;
    }
    try {
      const created = await repo.create({ ...input, now: input.now ?? now() });
      if (created) {
        await pushRealtime(created, false);
        void pushNotifications?.notify(created);
      }
      return created;
    } catch (error) {
      log({
        event: 'in_app_notification_create_failed',
        type: input.type,
        error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
      });
      return null;
    }
  };

  return {
    createForEvent: createAndPush,

    async notifyCardAssigned({
      cardId,
      boardId,
      cardTitle,
      actorUserId,
      actorName,
      recipientUserIds,
    }) {
      const uniqueTargets = [...new Set(recipientUserIds)].filter(id => id !== actorUserId);
      const created: InAppNotificationDto[] = [];
      for (const userId of uniqueTargets) {
        const item = await createAndPush({
          userId,
          actorUserId,
          type: 'card_assigned',
          title: 'Bạn được gán vào thẻ mới',
          message: `${actorName} đã gán bạn vào thẻ '${cardTitle}'`,
          boardId,
          cardId,
        });
        if (item) created.push(item);
      }
      return created;
    },

    async notifyCardComment({
      cardId,
      boardId,
      commentId,
      cardTitle,
      commentContent,
      actorUserId,
      actorName,
      recipientUserIds,
      excludeUserIds = [],
    }) {
      const excluded = new Set([actorUserId, ...excludeUserIds]);
      const uniqueTargets = [...new Set(recipientUserIds)].filter(id => !excluded.has(id));
      const created: InAppNotificationDto[] = [];
      const current = now();
      for (const userId of uniqueTargets) {
        try {
          const result = await repo.upsertCoalescedComment({
            userId,
            actorUserId,
            actorName,
            boardId,
            cardId,
            cardTitle,
            commentId,
            commentContent,
            dedupeKey: `inapp:comment-event:${commentId}:${userId}`,
            now: current,
            windowMs: COMMENT_COALESCE_WINDOW_MS,
          });
          if (result) {
            await pushRealtime(result.notification, result.isGroupedUpdate);
            if (!result.isGroupedUpdate) void pushNotifications?.notify(result.notification);
            created.push(result.notification);
          }
        } catch (error) {
          log({
            event: 'in_app_notification_coalesce_failed',
            type: 'card_comment',
            error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
          });
        }
      }
      return created;
    },

    async notifyCommentMention({
      cardId,
      boardId,
      commentId,
      cardTitle,
      commentContent,
      actorUserId,
      actorName,
      recipientUserIds,
    }) {
      const uniqueTargets = [...new Set(recipientUserIds)].filter(id => id !== actorUserId);
      const preview = cleanMentionPreview(commentContent);
      const created: InAppNotificationDto[] = [];
      for (const userId of uniqueTargets) {
        const item = await createAndPush({
          userId,
          actorUserId,
          type: 'comment_mention',
          title: 'Bạn được nhắc đến trong bình luận',
          message: `${actorName} đã nhắc đến bạn trong thẻ '${cardTitle}': ${preview}`,
          boardId,
          cardId,
          commentId,
          dedupeKey: `inapp:comment-mention:${commentId}:${userId}`,
          legacyMentionDedupeKey: `inapp:comment-event:${commentId}:${userId}`,
        });
        if (item) created.push(item);
      }
      return created;
    },

    async notifyInvitation({ scopeType, scopeId, inviteeEmails, actorUserId }) {
      const created: InAppNotificationDto[] = [];
      const resourceLabel = scopeType === 'workspace' ? 'Workspace' : 'Board';
      for (const email of new Set(inviteeEmails)) {
        try {
          const target = await repo.findInvitationTarget(scopeType, scopeId, email, actorUserId);
          if (!target) continue;
          const item = await createAndPush({
            userId: target.userId,
            actorUserId,
            type: 'invitation',
            title: `Lời mời tham gia ${resourceLabel}`,
            message: `${target.actorName} đã mời bạn tham gia ${resourceLabel} '${target.resourceName}'`,
            boardId: scopeType === 'board' ? scopeId : null,
          });
          if (item) created.push(item);
        } catch (error) {
          log({
            event: 'in_app_invitation_notify_failed',
            scopeType,
            scopeId,
            error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
          });
        }
      }
      return created;
    },

    async checkDueSoonCards() {
      const current = now();
      const windowEnd = new Date(current.getTime() + DUE_SOON_WINDOW_MS);
      const candidates = await repo.findDueSoonCandidates(current, windowEnd);
      let createdCount = 0;
      let emailedCount = 0;

      for (const candidate of candidates) {
        const dueDayKey = candidate.dueDate.toISOString().slice(0, 10);
        const dedupeKey = `inapp:due_soon:${candidate.cardId}:${candidate.recipientUserId}:${dueDayKey}`;
        const created = await createAndPush({
          userId: candidate.recipientUserId,
          actorUserId: null,
          type: 'due_soon',
          title: 'Thẻ sắp đến hạn chót',
          message: `Thẻ '${candidate.cardTitle}' sắp đến hạn chót vào ngày mai.`,
          boardId: candidate.boardId,
          cardId: candidate.cardId,
          dedupeKey,
        });

        if (created) {
          createdCount += 1;
          if (emailService && candidate.emailEnabled) {
            try {
              await emailService.enqueue({
                type: 'card_due_soon',
                token: created.id,
                recipient: candidate.recipientEmail,
                expiresAt: new Date(current.getTime() + DUE_SOON_EMAIL_TTL_MS),
                idempotencyKey: `notif:due_soon:${candidate.cardId}:${candidate.recipientUserId}:${dueDayKey}`,
                cardId: candidate.cardId,
                boardId: candidate.boardId,
                recipientUserId: candidate.recipientUserId,
                cardTitle: candidate.cardTitle,
                boardName: candidate.boardName,
                actorName: 'FlowBoard',
                dueDate: formatDueDateVi(candidate.dueDate),
              });
              emailedCount += 1;
            } catch (error) {
              log({
                event: 'due_soon_email_enqueue_failed',
                cardId: candidate.cardId,
                error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
              });
            }
          }
        }
      }

      return { createdCount, emailedCount };
    },

    listByUser(userId: string, query: ListNotificationsQuery): Promise<ListNotificationsResult> {
      return repo.listByUser(userId, query);
    },

    countUnread(userId: string): Promise<number> {
      return repo.countUnread(userId);
    },

    async markAsRead(userId: string, notificationId: string): Promise<InAppNotificationDto | null> {
      const updated = await repo.markAsRead(userId, notificationId);
      if (updated && realtimePublisher) {
        try {
          const unreadCount = await repo.countUnread(userId);
          realtimePublisher.notifyUser(userId, {
            type: 'notification:read',
            notificationId: updated.id,
            unreadCount,
            timestamp: now().toISOString(),
          });
        } catch {
          // Non-blocking
        }
      }
      return updated;
    },

    async dismiss(userId: string, notificationId: string): Promise<void> {
      if (!await repo.dismiss(userId, notificationId)) return;
      try {
        realtimePublisher?.notifyUser(userId, { type: 'notification:deleted', notificationId });
      } catch {
        // The notification stays dismissed if realtime delivery is unavailable.
      }
    },

    async markAllAsRead(userId: string): Promise<{ updatedCount: number }> {
      const result = await repo.markAllAsRead(userId);
      if (realtimePublisher) {
        try {
          realtimePublisher.notifyUser(userId, {
            type: 'notification:read_all',
            unreadCount: 0,
            timestamp: now().toISOString(),
          });
        } catch {
          // Non-blocking
        }
      }
      return result;
    },
  };
}
