import { apiRequest } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { getApiAuthOptions } from '../../auth/stores/useAuthStore'
import type {
  InAppNotificationDto,
  ListNotificationsParams,
  ListNotificationsResult,
  UnreadCountResult,
} from '../types/notification.types'

let mockNotifications: InAppNotificationDto[] = [
  {
    id: 'mock-notif-1',
    userId: 'user-1',
    actorUserId: 'actor-1',
    type: 'card_assigned',
    title: 'Bạn được gán vào thẻ mới',
    message: 'Admin User đã gán bạn vào thẻ \'Thiết kế giao diện Đăng nhập\'',
    boardId: 'board-mock-1',
    cardId: 'card-mock-1',
    commentId: null,
    isRead: false,
    readAt: null,
    createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
  },
  {
    id: 'mock-notif-2',
    userId: 'user-1',
    actorUserId: 'actor-2',
    type: 'card_comment',
    title: 'Bình luận mới trên thẻ của bạn',
    message: 'Admin User đã bình luận trên thẻ \'Thiết kế giao diện Đăng nhập\': Bạn đã xem qua phần mô tả mới chưa?',
    boardId: 'board-mock-1',
    cardId: 'card-mock-1',
    commentId: 'comment-mock-1',
    isRead: false,
    readAt: null,
    createdAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
  },
  {
    id: 'mock-notif-3',
    userId: 'user-1',
    actorUserId: 'actor-3',
    type: 'comment_mention',
    title: 'Bạn được nhắc đến trong bình luận',
    message: 'Member User đã nhắc đến bạn trong thẻ \'Thiết kế giao diện Đăng nhập\': Cần kiểm tra lại phần này.',
    boardId: 'board-mock-1',
    cardId: 'card-mock-1',
    commentId: 'comment-mock-2',
    isRead: false,
    readAt: null,
    createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
  },
  {
    id: 'mock-notif-4',
    userId: 'user-1',
    actorUserId: null,
    type: 'due_soon',
    title: 'Thẻ sắp đến hạn chót',
    message: 'Thẻ \'Thiết kế giao diện Đăng nhập\' sắp đến hạn chót vào ngày mai.',
    boardId: 'board-mock-1',
    cardId: 'card-mock-1',
    commentId: null,
    isRead: true,
    readAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    createdAt: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
  },
]

export const notificationApi = {
  async getNotifications(params: ListNotificationsParams = {}): Promise<ListNotificationsResult> {
    if (isMockMode()) {
      const limit = params.limit ?? 20
      const offset = params.offset ?? 0
      const status = params.status ?? 'all'

      let filtered = [...mockNotifications]
      if (status === 'unread') {
        filtered = filtered.filter((n) => !n.isRead)
      } else if (status === 'read') {
        filtered = filtered.filter((n) => n.isRead)
      }

      const items = filtered.slice(offset, offset + limit)
      const unreadCount = mockNotifications.filter((n) => !n.isRead).length
      return {
        items,
        total: filtered.length,
        unreadCount,
        limit,
        offset,
        hasMore: offset + limit < filtered.length,
      }
    }

    const query = new URLSearchParams()
    if (params.limit !== undefined) query.set('limit', String(params.limit))
    if (params.offset !== undefined) query.set('offset', String(params.offset))
    if (params.status) query.set('status', params.status)

    const res = await apiRequest<{ data: ListNotificationsResult }>(
      `/api/notifications?${query.toString()}`,
      { method: 'GET' },
      getApiAuthOptions()
    )
    return res.data
  },

  async getUnreadCount(): Promise<number> {
    if (isMockMode()) {
      return mockNotifications.filter((n) => !n.isRead).length
    }

    const res = await apiRequest<{ data: UnreadCountResult }>(
      '/api/notifications/unread-count',
      { method: 'GET' },
      getApiAuthOptions()
    )
    return res.data.unreadCount
  },

  async markAsRead(id: string): Promise<InAppNotificationDto | null> {
    if (isMockMode()) {
      const found = mockNotifications.find((n) => n.id === id)
      if (found) {
        found.isRead = true
        found.readAt = new Date().toISOString()
        return { ...found }
      }
      return null
    }

    const res = await apiRequest<{ data: InAppNotificationDto }>(
      `/api/notifications/${id}/read`,
      { method: 'PATCH' },
      getApiAuthOptions()
    )
    return res.data
  },

  async deleteNotification(id: string): Promise<void> {
    if (isMockMode()) {
      mockNotifications = mockNotifications.filter(notification => notification.id !== id)
      return
    }
    await apiRequest<void>(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' }, getApiAuthOptions())
  },

  async markAllAsRead(): Promise<{ updatedCount: number }> {
    if (isMockMode()) {
      let count = 0
      const now = new Date().toISOString()
      mockNotifications = mockNotifications.map((n) => {
        if (!n.isRead) {
          count++
          return { ...n, isRead: true, readAt: now }
        }
        return n
      })
      return { updatedCount: count }
    }

    const res = await apiRequest<{ data: { updatedCount: number } }>(
      '/api/notifications/read-all',
      { method: 'PATCH' },
      getApiAuthOptions()
    )
    return res.data
  },
}
