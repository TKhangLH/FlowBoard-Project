export type InAppNotificationType =
  | 'card_assigned'
  | 'card_comment'
  | 'comment_mention'
  | 'invitation'
  | 'due_soon'

export interface InAppNotificationDto {
  id: string
  userId: string
  actorUserId: string | null
  type: InAppNotificationType
  title: string
  message: string
  boardId: string | null
  cardId: string | null
  commentId: string | null
  isRead: boolean
  readAt: string | null
  createdAt: string
  updatedAt?: string
  groupCount?: number
  invalidationReason?: 'assignment_removed' | 'mention_removed' | 'comment_deleted' | null
  revision?: number
}

export interface ListNotificationsParams {
  limit?: number
  offset?: number
  status?: 'all' | 'unread' | 'read'
}

export interface ListNotificationsResult {
  items: InAppNotificationDto[]
  total: number
  unreadCount: number
  limit: number
  offset: number
  hasMore: boolean
}

export interface UnreadCountResult {
  unreadCount: number
}
