import { create } from 'zustand'
import { notificationApi } from '../api/notificationApi'
import { apiSessionRevision, subscribeApiSession } from '../../auth/apiSession'
import type { InAppNotificationDto } from '../types/notification.types'

interface NotificationState {
  notifications: InAppNotificationDto[]
  unreadCount: number
  total: number
  hasMore: boolean
  isLoading: boolean
  error: string | null
  filter: 'all' | 'unread' | 'read'
  minimumRevisions: ReadonlyMap<string, number>

  // Actions
  setFilter: (filter: 'all' | 'unread' | 'read') => void
  fetchUnreadCount: () => Promise<void>
  fetchNotifications: (reset?: boolean) => Promise<void>
  loadMore: () => Promise<void>
  markAsRead: (id: string) => Promise<void>
  markAllAsRead: () => Promise<void>
  deleteNotification: (id: string) => Promise<void>

  // Realtime updates
  handleNewNotification: (
    notification: InAppNotificationDto,
    unreadCount?: number,
    isGroupedUpdate?: boolean,
  ) => void
  handleNotificationRead: (notificationId: string, unreadCount?: number) => void
  handleNotificationReadAll: (unreadCount?: number) => void
  handleNotificationDeleted: (id: string) => void
  handleNotificationChanges: (items: Array<{ id: string; revision: number }>, listVisible: boolean) => Promise<void>
}

const PAGE_SIZE = 20
let listRequestId = 0
let countRequestId = 0
const dismissedIds = new Set<string>()

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  total: 0,
  hasMore: false,
  isLoading: false,
  error: null,
  filter: 'all',
  minimumRevisions: new Map(),

  setFilter: (filter) => {
    set({ filter })
    void get().fetchNotifications(true)
  },

  fetchUnreadCount: async () => {
    const requestId = ++countRequestId
    try {
      const unreadCount = await notificationApi.getUnreadCount()
      if (requestId === countRequestId) set({ unreadCount })
    } catch (err) {
      // Bỏ qua lỗi đếm im lặng để không làm gián đoạn header
      console.warn('Không thể tải số thông báo chưa đọc:', err)
    }
  },

  fetchNotifications: async (reset = false) => {
    const { filter, notifications, isLoading } = get()
    if (isLoading && !reset) return

    const requestId = ++listRequestId
    const unreadRequestId = ++countRequestId
    set({ isLoading: true, error: null })
    try {
      const offset = reset ? 0 : notifications.length
      const res = await notificationApi.getNotifications({
        limit: PAGE_SIZE,
        offset,
        status: filter,
      })
      if (requestId !== listRequestId) return

      const current = new Map(get().notifications.map(item => [item.id, item]))
      const merged = reset
        ? res.items.map(item => {
            const local = current.get(item.id)
            return local && (local.revision ?? 0) > (item.revision ?? 0) ? local : item
          })
        : [
            ...current.values(),
            ...res.items.filter(item => !current.has(item.id)),
          ]

      set({
        notifications: merged,
        total: res.total,
        ...(unreadRequestId === countRequestId ? { unreadCount: res.unreadCount } : {}),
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
    const session = apiSessionRevision()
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
      if (session !== apiSessionRevision()) return
      console.error('Lỗi khi đánh dấu thông báo đã đọc:', err)
      if (get().filter === filter && get().notifications === optimisticNotifications) {
        set({ notifications, unreadCount, total, hasMore })
      } else {
        void get().fetchNotifications(true)
      }
    }
  },

  markAllAsRead: async () => {
    const session = apiSessionRevision()
    if (get().unreadCount === 0) return
    get().handleNotificationReadAll(0)

    try {
      await notificationApi.markAllAsRead()
    } catch (err) {
      if (session !== apiSessionRevision()) return
      console.error('Lỗi khi đánh dấu tất cả đã đọc:', err)
      // Re-fetch nếu lỗi
      void get().fetchNotifications(true)
      void get().fetchUnreadCount()
    }
  },

  deleteNotification: async (id) => {
    const session = apiSessionRevision()
    await notificationApi.deleteNotification(id)
    if (session === apiSessionRevision()) get().handleNotificationDeleted(id)
  },

  handleNotificationDeleted: (id) => {
    if (dismissedIds.has(id)) return
    dismissedIds.add(id)
    const state = get()
    const item = state.notifications.find(notification => notification.id === id)
    if (item) {
      const notifications = state.notifications.filter(notification => notification.id !== id)
      const total = Math.max(0, state.total - 1)
      set({ notifications, total, hasMore: notifications.length < total,
        unreadCount: item.isRead ? state.unreadCount : Math.max(0, state.unreadCount - 1) })
    }
    if (state.isLoading) void get().fetchNotifications(true)
    else void get().fetchUnreadCount()
  },

  handleNotificationChanges: async (items, listVisible) => {
    set(state => {
      const minimumRevisions = new Map(state.minimumRevisions)
      for (const { id, revision } of items) {
        minimumRevisions.set(id, Math.max(revision, minimumRevisions.get(id) ?? 0))
      }
      return { minimumRevisions }
    })
    const state = get()
    if (listVisible || state.notifications.length > 0 || state.isLoading) {
      await state.fetchNotifications(true)
    } else {
      await state.fetchUnreadCount()
    }
  },

  handleNewNotification: (notification, unreadCount, isGroupedUpdate = false) => {
    if (dismissedIds.has(notification.id)) return
    set((state) => {
      const current = state.notifications.find((n) => n.id === notification.id)
      const revision = notification.revision ?? 0
      if (revision < (state.minimumRevisions.get(notification.id) ?? 0)) return state
      if (current) {
        // Group size increases with each update even when event timestamps are equal or out of order.
        const countDifference = (notification.groupCount ?? 1) - (current.groupCount ?? 1)
        const timeDifference = Date.parse(notification.updatedAt ?? notification.createdAt)
          - Date.parse(current.updatedAt ?? current.createdAt)
        const revisionDifference = revision - (current.revision ?? 0)
        if (revisionDifference < 0 || (revisionDifference === 0
          && (countDifference < 0 || (countDifference === 0 && timeDifference < 0)))) return state
      }

      const preserveRead = current?.isRead && !notification.isRead
      const nextNotification = preserveRead
        ? { ...notification, isRead: true, readAt: current.readAt }
        : notification

      // Nếu đang filter 'read' và notification là unread → không thêm vào list (nhưng vẫn tăng unreadCount)
      const shouldAppendToList = state.filter !== 'read' || nextNotification.isRead

      const remaining = state.notifications.filter((n) => n.id !== notification.id)
      const nextNotifications = shouldAppendToList
        ? [nextNotification, ...remaining]
        : current
          ? remaining
          : state.notifications

      const shouldIncrementTotal = !current && !isGroupedUpdate
      const nextUnreadCount =
        unreadCount !== undefined && !preserveRead
          ? unreadCount
          : state.unreadCount + (current || isGroupedUpdate || notification.isRead ? 0 : 1)

      if (unreadCount !== undefined && !preserveRead) countRequestId++

      return {
        notifications: nextNotifications,
        unreadCount: nextUnreadCount,
        total: state.total + (shouldIncrementTotal ? 1 : 0),
      }
    })
  },

  handleNotificationRead: (notificationId, unreadCount) => {
    if (dismissedIds.has(notificationId)) return
    countRequestId++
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
    countRequestId++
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

// Token rotation through publishApiAccessToken and same-user metadata updates
// preserve this revision. Logout/account replacement invalidates every request.
subscribeApiSession(() => {
  dismissedIds.clear()
  listRequestId++
  countRequestId++
  useNotificationStore.setState({
    notifications: [], unreadCount: 0, total: 0, hasMore: false,
    isLoading: false, error: null, filter: 'all', minimumRevisions: new Map(),
  })
})
