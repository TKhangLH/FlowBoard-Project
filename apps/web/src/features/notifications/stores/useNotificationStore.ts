import { create } from 'zustand'
import { notificationApi } from '../api/notificationApi'
import type { InAppNotificationDto } from '../types/notification.types'

interface NotificationState {
  notifications: InAppNotificationDto[]
  unreadCount: number
  total: number
  hasMore: boolean
  isLoading: boolean
  error: string | null
  filter: 'all' | 'unread' | 'read'

  // Actions
  setFilter: (filter: 'all' | 'unread' | 'read') => void
  fetchUnreadCount: () => Promise<void>
  fetchNotifications: (reset?: boolean) => Promise<void>
  loadMore: () => Promise<void>
  markAsRead: (id: string) => Promise<void>
  markAllAsRead: () => Promise<void>

  // Realtime updates
  handleNewNotification: (notification: InAppNotificationDto, unreadCount?: number) => void
  handleNotificationRead: (notificationId: string, unreadCount?: number) => void
  handleNotificationReadAll: (unreadCount?: number) => void
}

const PAGE_SIZE = 20

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  total: 0,
  hasMore: false,
  isLoading: false,
  error: null,
  filter: 'all',

  setFilter: (filter) => {
    set({ filter })
    void get().fetchNotifications(true)
  },

  fetchUnreadCount: async () => {
    try {
      const unreadCount = await notificationApi.getUnreadCount()
      set({ unreadCount })
    } catch (err) {
      // Bỏ qua lỗi đếm im lặng để không làm gián đoạn header
      console.warn('Không thể tải số thông báo chưa đọc:', err)
    }
  },

  fetchNotifications: async (reset = false) => {
    const { filter, notifications, isLoading } = get()
    if (isLoading && !reset) return

    set({ isLoading: true, error: null })
    try {
      const offset = reset ? 0 : notifications.length
      const res = await notificationApi.getNotifications({
        limit: PAGE_SIZE,
        offset,
        status: filter,
      })

      set({
        notifications: reset ? res.items : [...notifications, ...res.items],
        total: res.total,
        unreadCount: res.unreadCount,
        hasMore: res.hasMore,
        isLoading: false,
      })
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Không thể tải danh sách thông báo',
        isLoading: false,
      })
    }
  },

  loadMore: async () => {
    const { hasMore, isLoading } = get()
    if (!hasMore || isLoading) return
    await get().fetchNotifications(false)
  },

  markAsRead: async (id: string) => {
    const { notifications, unreadCount } = get()
    const target = notifications.find((n) => n.id === id)

    // Lưu snapshot để rollback
    const originalNotifications = notifications
    const originalUnreadCount = unreadCount

    // Optimistic UI update
    if (target && !target.isRead) {
      set({
        notifications: notifications.map((n) =>
          n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n
        ),
        unreadCount: Math.max(0, unreadCount - 1),
      })
    }

    try {
      await notificationApi.markAsRead(id)
    } catch (err) {
      console.error('Lỗi khi đánh dấu thông báo đã đọc:', err)
      // Rollback
      set({ notifications: originalNotifications, unreadCount: originalUnreadCount })
    }
  },

  markAllAsRead: async () => {
    const { notifications } = get()
    const hasUnread = notifications.some((n) => !n.isRead)
    if (!hasUnread) return

    const now = new Date().toISOString()
    // Optimistic UI update
    set({
      notifications: notifications.map((n) => ({ ...n, isRead: true, readAt: n.readAt || now })),
      unreadCount: 0,
    })

    try {
      await notificationApi.markAllAsRead()
    } catch (err) {
      console.error('Lỗi khi đánh dấu tất cả đã đọc:', err)
      // Re-fetch nếu lỗi
      void get().fetchNotifications(true)
      void get().fetchUnreadCount()
    }
  },

  handleNewNotification: (notification, unreadCount) => {
    set((state) => {
      // Chống trùng nếu đã có trong mảng
      const exists = state.notifications.some((n) => n.id === notification.id)

      // Nếu đang filter 'read' và notification là unread → không thêm vào list (nhưng vẫn tăng unreadCount)
      const shouldAppendToList = state.filter !== 'read' || notification.isRead

      const nextNotifications = exists
        ? state.notifications.map((n) => (n.id === notification.id ? notification : n))
        : shouldAppendToList
          ? [notification, ...state.notifications]
          : state.notifications

      const nextUnreadCount =
        unreadCount !== undefined ? unreadCount : state.unreadCount + (notification.isRead ? 0 : 1)

      return {
        notifications: nextNotifications,
        unreadCount: nextUnreadCount,
        total: state.total + (exists ? 0 : 1),
      }
    })
  },

  handleNotificationRead: (notificationId, unreadCount) => {
    set((state) => {
      const nextNotifications = state.notifications.map((n) =>
        n.id === notificationId ? { ...n, isRead: true, readAt: new Date().toISOString() } : n
      )
      const nextUnreadCount =
        unreadCount !== undefined ? unreadCount : Math.max(0, state.unreadCount - 1)
      return {
        notifications: nextNotifications,
        unreadCount: nextUnreadCount,
      }
    })
  },

  handleNotificationReadAll: (unreadCount = 0) => {
    set((state) => ({
      notifications: state.notifications.map((n) => ({
        ...n,
        isRead: true,
        readAt: n.readAt || new Date().toISOString(),
      })),
      unreadCount,
    }))
  },
}))
