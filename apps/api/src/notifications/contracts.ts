import type { NotificationGroupActor } from './coalesce.js';

export type InAppNotificationType =
  | 'card_assigned'
  | 'card_comment'
  | 'comment_mention'
  | 'invitation'
  | 'due_soon';

export type NotificationInvalidationReason = 'assignment_removed' | 'mention_removed' | 'comment_deleted';

export interface InAppNotificationDto {
  id: string;
  userId: string;
  actorUserId: string | null;
  type: InAppNotificationType;
  title: string;
  message: string;
  boardId: string | null;
  cardId: string | null;
  commentId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt?: string;
  groupCount?: number;
  invalidationReason?: NotificationInvalidationReason | null;
  revision?: number;
}

export interface CreateInAppNotificationInput {
  userId: string;
  actorUserId: string | null;
  type: InAppNotificationType;
  title: string;
  message: string;
  boardId?: string | null;
  cardId?: string | null;
  commentId?: string | null;
  dedupeKey?: string | null;
  legacyMentionDedupeKey?: string;
  now?: Date;
}

export interface CoalesceCommentNotificationInput {
  userId: string;
  actorUserId: string;
  actorName: string;
  boardId: string;
  cardId: string;
  cardTitle: string;
  commentId: string;
  commentContent: string;
  dedupeKey: string;
  now: Date;
  windowMs: number;
}

export interface CoalesceCommentNotificationResult {
  notification: InAppNotificationDto;
  isGroupedUpdate: boolean;
  actors?: NotificationGroupActor[];
}

export interface ListNotificationsQuery {
  limit: number;
  offset: number;
  status?: 'all' | 'unread' | 'read';
}

export interface ListNotificationsResult {
  items: InAppNotificationDto[];
  total: number;
  unreadCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface DueSoonCandidate {
  cardId: string;
  boardId: string;
  cardTitle: string;
  boardName: string;
  dueDate: Date;
  recipientUserId: string;
  recipientEmail: string;
  emailEnabled: boolean;
}

export interface InvitationTargetInfo {
  userId: string;
  email: string;
  actorName: string;
  resourceName: string;
}

export interface InAppNotificationRepository {
  create(input: CreateInAppNotificationInput): Promise<InAppNotificationDto | null>;
  upsertCoalescedComment(input: CoalesceCommentNotificationInput): Promise<CoalesceCommentNotificationResult | null>;
  listByUser(userId: string, query: ListNotificationsQuery): Promise<ListNotificationsResult>;
  countUnread(userId: string): Promise<number>;
  markAsRead(userId: string, notificationId: string): Promise<InAppNotificationDto | null>;
  dismiss(userId: string, notificationId: string): Promise<boolean>;
  markAllAsRead(userId: string): Promise<{ updatedCount: number }>;
  findInvitationTarget(
    scopeType: 'board' | 'workspace',
    scopeId: string,
    inviteeEmail: string,
    actorUserId: string,
  ): Promise<InvitationTargetInfo | null>;
  findDueSoonCandidates(windowStart: Date, windowEnd: Date): Promise<DueSoonCandidate[]>;
}

export interface InAppNotificationService {
  createForEvent(input: CreateInAppNotificationInput): Promise<InAppNotificationDto | null>;
  notifyCardAssigned(params: {
    cardId: string;
    boardId: string;
    cardTitle: string;
    actorUserId: string;
    actorName: string;
    recipientUserIds: readonly string[];
  }): Promise<InAppNotificationDto[]>;
  notifyCardComment(params: {
    cardId: string;
    boardId: string;
    commentId: string;
    cardTitle: string;
    commentContent: string;
    actorUserId: string;
    actorName: string;
    recipientUserIds: readonly string[];
    excludeUserIds?: readonly string[];
  }): Promise<InAppNotificationDto[]>;
  notifyCommentMention(params: {
    cardId: string;
    boardId: string;
    commentId: string;
    cardTitle: string;
    commentContent: string;
    actorUserId: string;
    actorName: string;
    recipientUserIds: readonly string[];
  }): Promise<InAppNotificationDto[]>;
  notifyInvitation(params: {
    scopeType: 'board' | 'workspace';
    scopeId: string;
    inviteeEmails: readonly string[];
    actorUserId: string;
  }): Promise<InAppNotificationDto[]>;
  checkDueSoonCards(): Promise<{ createdCount: number; emailedCount: number }>;
  listByUser(userId: string, query: ListNotificationsQuery): Promise<ListNotificationsResult>;
  countUnread(userId: string): Promise<number>;
  markAsRead(userId: string, notificationId: string): Promise<InAppNotificationDto | null>;
  dismiss(userId: string, notificationId: string): Promise<void>;
  markAllAsRead(userId: string): Promise<{ updatedCount: number }>;
}
