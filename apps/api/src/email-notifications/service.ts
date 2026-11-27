import { randomUUID } from 'node:crypto';
import type { EmailCommand, EmailService } from '../email/contracts.js';
import type { InAppNotificationService } from '../notifications/contracts.js';
import type {
  EmailNotificationPreferencesDto,
  EmailNotificationRepository,
  EmailNotificationService,
  UpdateEmailNotificationPreferencesInput,
} from './contracts.js';

export const DEFAULT_NOTIFICATION_TTL_MS = 60 * 60 * 1000;

export interface CreateEmailNotificationServiceOptions {
  repo: EmailNotificationRepository;
  emailService: EmailService;
  inAppNotifications?: InAppNotificationService;
  now?: () => Date;
  ttlMs?: number;
  log?: (event: Record<string, unknown>) => void;
}

export function createEmailNotificationService({
  repo,
  emailService,
  inAppNotifications,
  now = () => new Date(),
  ttlMs = DEFAULT_NOTIFICATION_TTL_MS,
  log = () => {},
}: CreateEmailNotificationServiceOptions): EmailNotificationService {
  const safeEnqueue = async (command: EmailCommand) => {
    try {
      await emailService.enqueue(command);
    } catch (error) {
      log({
        event: 'email_notification_enqueue_failed',
        type: command.type,
        error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
      });
    }
  };

  return {
    getPreferences(userId: string): Promise<EmailNotificationPreferencesDto> {
      return repo.getPreferences(userId);
    },

    updatePreferences(
      userId: string,
      input: UpdateEmailNotificationPreferencesInput,
    ): Promise<EmailNotificationPreferencesDto> {
      return repo.updatePreferences(userId, input);
    },

    async notifyCardAssigned(
      cardId: string,
      assignedUserIds: readonly string[],
      actorUserId: string,
    ): Promise<void> {
      try {
        const context = await repo.findCardAssignedContext(cardId, assignedUserIds, actorUserId);
        if (!context || context.recipients.length === 0) return;

        if (inAppNotifications) {
          await inAppNotifications.notifyCardAssigned({
            cardId: context.cardId,
            boardId: context.boardId,
            cardTitle: context.cardTitle,
            actorUserId,
            actorName: context.actorName,
            recipientUserIds: context.recipients.map(r => r.userId),
          });
        }

        const expiresAt = new Date(now().getTime() + ttlMs);
        const eventId = randomUUID();
        for (const recipient of context.recipients) {
          if (recipient.emailEnabled === false) continue;
          await safeEnqueue({
            type: 'card_assigned',
            token: eventId,
            recipient: recipient.email,
            expiresAt,
            idempotencyKey: `notif:assign:${context.cardId}:${recipient.userId}:${eventId}`,
            cardId: context.cardId,
            boardId: context.boardId,
            recipientUserId: recipient.userId,
            cardTitle: context.cardTitle,
            boardName: context.boardName,
            actorName: context.actorName,
          });
        }
      } catch (error) {
        log({
          event: 'email_notification_dispatch_failed',
          type: 'card_assigned',
          cardId,
          error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
        });
      }
    },

    async notifyCardComment(
      cardId: string,
      commentId: string,
      commentContent: string,
      actorUserId: string,
      mentionedUserIds: readonly string[] = [],
    ): Promise<void> {
      try {
        const context = await repo.findCardCommentContext(cardId, actorUserId);
        if (!context || context.recipients.length === 0) return;

        if (inAppNotifications) {
          await inAppNotifications.notifyCardComment({
            cardId: context.cardId,
            boardId: context.boardId,
            commentId,
            cardTitle: context.cardTitle,
            commentContent,
            actorUserId,
            actorName: context.actorName,
            recipientUserIds: context.recipients.map(r => r.userId),
            excludeUserIds: mentionedUserIds,
          });
        }

        const expiresAt = new Date(now().getTime() + ttlMs);
        for (const recipient of context.recipients) {
          if (recipient.emailEnabled === false) continue;
          await safeEnqueue({
            type: 'card_comment',
            token: commentId,
            recipient: recipient.email,
            expiresAt,
            idempotencyKey: `notif:comment:${commentId}:${recipient.userId}`,
            cardId: context.cardId,
            boardId: context.boardId,
            recipientUserId: recipient.userId,
            cardTitle: context.cardTitle,
            boardName: context.boardName,
            actorName: context.actorName,
            commentContent,
          });
        }
      } catch (error) {
        log({
          event: 'email_notification_dispatch_failed',
          type: 'card_comment',
          cardId,
          commentId,
          error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
        });
      }
    },

    async notifyCommentMention(
      cardId: string,
      commentId: string,
      commentContent: string,
      mentionedUserIds: readonly string[],
      actorUserId: string,
    ): Promise<void> {
      try {
        const context = await repo.findCommentMentionContext(cardId, mentionedUserIds, actorUserId);
        if (!context || context.recipients.length === 0) return;

        if (inAppNotifications) {
          await inAppNotifications.notifyCommentMention({
            cardId: context.cardId,
            boardId: context.boardId,
            commentId,
            cardTitle: context.cardTitle,
            commentContent,
            actorUserId,
            actorName: context.actorName,
            recipientUserIds: context.recipients.map(r => r.userId),
          });
        }

        const expiresAt = new Date(now().getTime() + ttlMs);
        for (const recipient of context.recipients) {
          if (recipient.emailEnabled === false) continue;
          await safeEnqueue({
            type: 'comment_mention',
            token: commentId,
            recipient: recipient.email,
            expiresAt,
            idempotencyKey: `notif:mention:${commentId}:${recipient.userId}`,
            cardId: context.cardId,
            boardId: context.boardId,
            recipientUserId: recipient.userId,
            cardTitle: context.cardTitle,
            boardName: context.boardName,
            actorName: context.actorName,
            commentContent,
          });
        }
      } catch (error) {
        log({
          event: 'email_notification_dispatch_failed',
          type: 'comment_mention',
          cardId,
          commentId,
          error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
        });
      }
    },

    canDeliver(command: EmailCommand) {
      return repo.canDeliverNotification(command);
    },
  };
}
