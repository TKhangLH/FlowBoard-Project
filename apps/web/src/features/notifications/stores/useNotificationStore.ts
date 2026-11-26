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
  handleNewNotification: (
    notification: InAppNotificationDto,
    unreadCount?: number,
    isGroupedUpdate?: boolean,
  ) => void
  handleNotificationRead: (notificationId: string, unreadCount?: number) => void
  handleNotificationReadAll: (unreadCount?: number) => void
}

const PAGE_SIZE = 20
let listRequestId = 0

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

    const requestId = ++listRequestId
    set({ isLoading: true, error: null })
    try {
      const offset = reset ? 0 : notifications.length
      const res = await notificationApi.getNotifications({
        limit: PAGE_SIZE,
        offset,
        status: filter,
      })
      if (requestId !== listRequestId) return

      const merged = reset
        ? res.items
        : [
            ...notifications,
            ...res.items.filter((item) => !notifications.some((existing) => existing.id === item.id)),
          ]

      set({
        notifications: merged,
        total: res.total,
        unreadCount: res.unreadCount,
        hasMore: res.hasMore,
        isLoading: false,
      })
    } catch (err) {
      if (requestId !== listRequestId) return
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
    const { notifications, unreadCount, filter, total, hasMore } = get()
    const target = notifications.find((n) => n.id === id)

    // Optimistic UI update
    if (target && !target.isRead) {
      get().handleNotificationRead(id, Math.max(0, unreadCount - 1))
    }
    const optimisticNotifications = get().notifications

    try {
      await notificationApi.markAsRead(id)
    } catch (err) {
      console.error('Lỗi khi đánh dấu thông báo đã đọc:', err)
      if (get().filter === filter && get().notifications === optimisticNotifications) {
        set({ notifications, unreadCount, total, hasMore })
      } else {
        void get().fetchNotifications(true)
      }
    }
  },

  markAllAsRead: async () => {
    if (get().unreadCount === 0) return
    get().handleNotificationReadAll(0)

    try {
      await notificationApi.markAllAsRead()
    } catch (err) {
      console.error('Lỗi khi đánh dấu tất cả đã đọc:', err)
      // Re-fetch nếu lỗi
      void get().fetchNotifications(true)
      void get().fetchUnreadCount()
    }
  },

  handleNewNotification: (notification, unreadCount, isGroupedUpdate = false) => {
    set((state) => {
      const exists = state.notifications.some((n) => n.id === notification.id)

      // Nếu đang filter 'read' và notification là unread → không thêm vào list (nhưng vẫn tăng unreadCount)
      const shouldAppendToList = state.filter !== 'read' || notification.isRead

      const remaining = state.notifications.filter((n) => n.id !== notification.id)
      const nextNotifications = shouldAppendToList
        ? [notification, ...remaining]
        : exists
          ? remaining
          : state.notifications

      const shouldIncrementTotal = !exists && !isGroupedUpdate
      const nextUnreadCount =
        unreadCount !== undefined
          ? unreadCount
          : state.unreadCount + (exists || isGroupedUpdate || notification.isRead ? 0 : 1)

      return {
        notifications: nextNotifications,
        unreadCount: nextUnreadCount,
        total: state.total + (shouldIncrementTotal ? 1 : 0),
      }
    })
  },

  handleNotificationRead: (notificationId, unreadCount) => {
    set((state) => {
      const nextUnreadCount =
        unreadCount !== undefined ? unreadCount : Math.max(0, state.unreadCount - 1)
      if (state.filter === 'unread') {
        const notifications = state.notifications.filter((item) => item.id !== notificationId)
        return {
          notifications,
          unreadCount: nextUnreadCount,
          total: nextUnreadCount,
          hasMore: notifications.length < nextUnreadCount,
        }
      }
      return {
        notifications: state.notifications.map((n) =>
          n.id === notificationId ? { ...n, isRead: true, readAt: n.readAt || new Date().toISOString() } : n
        ),
        unreadCount: nextUnreadCount,
      }
    })
  },

  handleNotificationReadAll: (unreadCount = 0) => {
    if (get().filter === 'unread') {
      listRequestId++
      set({ notifications: [], unreadCount, total: unreadCount, hasMore: unreadCount > 0, isLoading: false })
      return
    }
    const readAt = new Date().toISOString()
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, isRead: true, readAt: n.readAt || readAt })),
      unreadCount,
    }))
  },
}))
