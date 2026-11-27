import type { EmailCommand, EmailDeliveryGuard } from '../email/contracts.js';

export interface EmailNotificationPreferencesDto {
  cardAssigned: boolean;
  cardComment: boolean;
  commentMention: boolean;
  dueSoon?: boolean;
  updatedAt: string | null;
}

export interface UpdateEmailNotificationPreferencesInput {
  cardAssigned?: boolean;
  cardComment?: boolean;
  commentMention?: boolean;
  dueSoon?: boolean;
}

export interface NotificationRecipient {
  userId: string;
  email: string;
  fullName: string;
  emailEnabled?: boolean;
}

export interface CardNotificationContext {
  cardId: string;
  boardId: string;
  cardTitle: string;
  boardName: string;
  actorName: string;
  recipients: NotificationRecipient[];
}

export interface EmailNotificationRepository {
  getPreferences(userId: string): Promise<EmailNotificationPreferencesDto>;
  updatePreferences(
    userId: string,
    input: UpdateEmailNotificationPreferencesInput,
  ): Promise<EmailNotificationPreferencesDto>;
  findCardAssignedContext(
    cardId: string,
    assignedUserIds: readonly string[],
    actorUserId: string,
  ): Promise<CardNotificationContext | null>;
  findCardCommentContext(
    cardId: string,
    actorUserId: string,
  ): Promise<CardNotificationContext | null>;
  findCommentMentionContext(
    cardId: string,
    mentionedUserIds: readonly string[],
    actorUserId: string,
  ): Promise<CardNotificationContext | null>;
  canDeliverNotification: EmailDeliveryGuard;
}

export interface EmailNotificationService {
  getPreferences(userId: string): Promise<EmailNotificationPreferencesDto>;
  updatePreferences(
    userId: string,
    input: UpdateEmailNotificationPreferencesInput,
  ): Promise<EmailNotificationPreferencesDto>;
  notifyCardAssigned(
    cardId: string,
    assignedUserIds: readonly string[],
    actorUserId: string,
  ): Promise<void>;
  notifyCardComment(
    cardId: string,
    commentId: string,
    commentContent: string,
    actorUserId: string,
    mentionedUserIds?: readonly string[],
  ): Promise<void>;
  notifyCommentMention(
    cardId: string,
    commentId: string,
    commentContent: string,
    mentionedUserIds: readonly string[],
    actorUserId: string,
  ): Promise<void>;
  canDeliver(command: EmailCommand): Promise<{ allow: boolean; code?: string }>;
}
