// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useNotificationStore } from '../stores/useNotificationStore'
import { notificationApi } from '../api/notificationApi'
import type { InAppNotificationDto } from '../types/notification.types'

describe('useNotificationStore', () => {
  const sampleNotification: InAppNotificationDto = {
    id: 'n-1',
    userId: 'u-1',
    actorUserId: 'u-2',
    type: 'card_assigned',
    title: 'Gán thẻ',
    message: 'Bạn được gán vào thẻ A',
    boardId: 'b-1',
    cardId: 'c-1',
    commentId: null,
    isRead: false,
    readAt: null,
    createdAt: '2026-11-24T10:00:00.000Z',
  }

  beforeEach(() => {
    vi.restoreAllMocks()
    useNotificationStore.setState({
      notifications: [],
      unreadCount: 0,
      total: 0,
      hasMore: false,
      isLoading: false,
      error: null,
      filter: 'all',
    })
  })

  it('fetchUnreadCount cập nhật số lượng thông báo chưa đọc', async () => {
    vi.spyOn(notificationApi, 'getUnreadCount').mockResolvedValueOnce(7)

    await useNotificationStore.getState().fetchUnreadCount()
    expect(useNotificationStore.getState().unreadCount).toBe(7)
  })

  it('fetchNotifications tải danh sách và cập nhật trạng thái', async () => {
    vi.spyOn(notificationApi, 'getNotifications').mockResolvedValueOnce({
      items: [sampleNotification],
      total: 1,
      unreadCount: 1,
      limit: 20,
      offset: 0,
      hasMore: false,
    })

    await useNotificationStore.getState().fetchNotifications(true)
    expect(useNotificationStore.getState().notifications).toHaveLength(1)
    expect(useNotificationStore.getState().unreadCount).toBe(1)
    expect(useNotificationStore.getState().total).toBe(1)
  })

  it('markAsRead cập nhật optimistic UI và gọi API', async () => {
    useNotificationStore.setState({
      notifications: [sampleNotification],
      unreadCount: 1,
    })

    const markSpy = vi.spyOn(notificationApi, 'markAsRead').mockResolvedValueOnce({
      ...sampleNotification,
      isRead: true,
      readAt: new Date().toISOString(),
    })

    await useNotificationStore.getState().markAsRead('n-1')
    expect(useNotificationStore.getState().notifications[0].isRead).toBe(true)
    expect(useNotificationStore.getState().unreadCount).toBe(0)
    expect(markSpy).toHaveBeenCalledWith('n-1')
  })

  it('markAllAsRead cập nhật optimistic tất cả mục thành đã đọc', async () => {
    useNotificationStore.setState({
      notifications: [sampleNotification, { ...sampleNotification, id: 'n-2' }],
      unreadCount: 2,
    })

    const markAllSpy = vi.spyOn(notificationApi, 'markAllAsRead').mockResolvedValueOnce({ updatedCount: 2 })

    await useNotificationStore.getState().markAllAsRead()
    expect(useNotificationStore.getState().notifications.every((n) => n.isRead)).toBe(true)
    expect(useNotificationStore.getState().unreadCount).toBe(0)
    expect(markAllSpy).toHaveBeenCalled()
  })

  it('markAllAsRead xóa các mục khỏi tab chưa đọc và bỏ qua phản hồi danh sách cũ', async () => {
    const oldList = {
      items: [sampleNotification], total: 2, unreadCount: 2, limit: 20, offset: 0, hasMore: true,
    }
    let resolveList!: (value: typeof oldList) => void
    vi.spyOn(notificationApi, 'getNotifications').mockReturnValueOnce(
      new Promise(resolve => { resolveList = resolve }),
    )
    const markAll = vi.spyOn(notificationApi, 'markAllAsRead').mockResolvedValueOnce({ updatedCount: 2 })
    useNotificationStore.setState({
      filter: 'unread', notifications: [sampleNotification], total: 2, unreadCount: 2, hasMore: true,
    })

    const pendingList = useNotificationStore.getState().fetchNotifications(true)
    await useNotificationStore.getState().markAllAsRead()
    resolveList(oldList)
    await pendingList

    expect(markAll).toHaveBeenCalledOnce()
    expect(useNotificationStore.getState()).toMatchObject({
      notifications: [], total: 0, unreadCount: 0, hasMore: false, isLoading: false,
    })
  })

  it('đồng bộ sự kiện đã đọc từ tab khác vào bộ lọc chưa đọc', () => {
    const secondNotification = { ...sampleNotification, id: 'n-2' }
    useNotificationStore.setState({
      filter: 'unread', notifications: [sampleNotification, secondNotification], total: 2, unreadCount: 2,
    })

    useNotificationStore.getState().handleNotificationRead(sampleNotification.id, 1)
    expect(useNotificationStore.getState()).toMatchObject({
      notifications: [secondNotification], total: 1, unreadCount: 1, hasMore: false,
    })

    useNotificationStore.getState().handleNotificationReadAll(0)
    expect(useNotificationStore.getState()).toMatchObject({
      notifications: [], total: 0, unreadCount: 0, hasMore: false,
    })
  })

  it('handleNewNotification xử lý sự kiện realtime qua WebSocket', () => {
    useNotificationStore.getState().handleNewNotification(sampleNotification, 1)

    expect(useNotificationStore.getState().notifications).toHaveLength(1)
    expect(useNotificationStore.getState().unreadCount).toBe(1)

    // Nhận lại cùng id thì không bị trùng lặp
    useNotificationStore.getState().handleNewNotification(sampleNotification, 1)
    expect(useNotificationStore.getState().notifications).toHaveLength(1)
  })

  it('handleNotificationRead và handleNotificationReadAll đồng bộ realtime đa tab', () => {
    useNotificationStore.setState({
      notifications: [sampleNotification],
      unreadCount: 1,
    })

    useNotificationStore.getState().handleNotificationRead('n-1', 0)
    expect(useNotificationStore.getState().notifications[0].isRead).toBe(true)
    expect(useNotificationStore.getState().unreadCount).toBe(0)

    useNotificationStore.getState().handleNotificationReadAll(0)
    expect(useNotificationStore.getState().unreadCount).toBe(0)
  })

  it('markAsRead rollback lại trạng thái cũ khi API lỗi', async () => {
    useNotificationStore.setState({
      notifications: [sampleNotification],
      unreadCount: 1,
    })

    vi.spyOn(notificationApi, 'markAsRead').mockRejectedValueOnce(new Error('Network error'))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await useNotificationStore.getState().markAsRead('n-1')

    // Trạng thái rollback về ban đầu
    expect(useNotificationStore.getState().notifications[0].isRead).toBe(false)
    expect(useNotificationStore.getState().unreadCount).toBe(1)
    consoleSpy.mockRestore()
  })

  it('handleNewNotification không thêm thông báo chưa đọc vào list khi đang filter read nhưng vẫn tăng unreadCount', () => {
    useNotificationStore.setState({
      filter: 'read',
      notifications: [],
      unreadCount: 0,
      total: 0,
    })

    useNotificationStore.getState().handleNewNotification(sampleNotification)

    // Không thêm vào danh sách hiển thị
    expect(useNotificationStore.getState().notifications).toHaveLength(0)
    // Nhưng unreadCount và total vẫn tăng
    expect(useNotificationStore.getState().unreadCount).toBe(1)
    expect(useNotificationStore.getState().total).toBe(1)
  })

  it('handleNewNotification đưa thông báo gộp lên đầu danh sách và giữ nguyên total/unreadCount', () => {
    const olderComment: InAppNotificationDto = {
      ...sampleNotification,
      id: 'n-comment-1',
      type: 'card_comment',
      title: 'Bình luận mới trên thẻ',
      message: "Admin User đã bình luận trên thẻ 'Card A': Hi",
      createdAt: '2026-11-24T10:00:00.000Z',
      updatedAt: '2026-11-24T10:00:00.000Z',
      groupCount: 1,
    }
    const newerAssign: InAppNotificationDto = {
      ...sampleNotification,
      id: 'n-assign-2',
      createdAt: '2026-11-24T10:00:30.000Z',
    }

    useNotificationStore.setState({
      filter: 'all',
      notifications: [newerAssign, olderComment],
      unreadCount: 2,
      total: 2,
    })

    const coalescedUpdate: InAppNotificationDto = {
      ...olderComment,
      message: "Admin User và Trần Thị B đã bình luận (2 bình luận) trên thẻ 'Card A'",
      updatedAt: '2026-11-24T10:01:00.000Z',
      groupCount: 2,
    }

    useNotificationStore.getState().handleNewNotification(coalescedUpdate, 2, true)

    const state = useNotificationStore.getState()
    expect(state.notifications.map((n) => n.id)).toEqual(['n-comment-1', 'n-assign-2'])
    expect(state.notifications[0].message).toContain('Admin User và Trần Thị B')
    expect(state.notifications[0].groupCount).toBe(2)
    expect(state.total).toBe(2)
    expect(state.unreadCount).toBe(2)
  })

  it('handleNewNotification với isGroupedUpdate=true từ trang sau không tăng total và loadMore không bị trùng', async () => {
    useNotificationStore.setState({
      filter: 'all',
      notifications: [sampleNotification],
      unreadCount: 2,
      total: 2,
      hasMore: true,
    })

    const promotedFromPage2: InAppNotificationDto = {
      ...sampleNotification,
      id: 'n-page-2',
      type: 'card_comment',
      message: "Admin User đã bình luận 2 lần trên thẻ 'Card A'",
      updatedAt: '2026-11-24T10:01:30.000Z',
      groupCount: 2,
    }

    useNotificationStore.getState().handleNewNotification(promotedFromPage2, 2, true)
    expect(useNotificationStore.getState().notifications.map((n) => n.id)).toEqual(['n-page-2', 'n-1'])
    expect(useNotificationStore.getState().total).toBe(2)

    vi.spyOn(notificationApi, 'getNotifications').mockResolvedValueOnce({
      items: [promotedFromPage2],
      total: 2,
      unreadCount: 2,
      limit: 20,
      offset: 2,
      hasMore: false,
    })

    await useNotificationStore.getState().loadMore()
    expect(useNotificationStore.getState().notifications.map((n) => n.id)).toEqual(['n-page-2', 'n-1'])
  })
})
