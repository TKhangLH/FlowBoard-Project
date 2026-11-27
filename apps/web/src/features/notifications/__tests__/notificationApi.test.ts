// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as apiModule from '../../../api'
import * as dataModeModule from '../../../dataMode'
import { notificationApi } from '../api/notificationApi'

describe('notificationApi', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)
  })

  it('gọi GET /api/notifications với query params chính xác', async () => {
    const apiRequestSpy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
      data: {
        items: [],
        total: 0,
        unreadCount: 0,
        limit: 10,
        offset: 0,
        hasMore: false,
      },
    })

    const result = await notificationApi.getNotifications({ limit: 10, offset: 0, status: 'unread' })

    expect(apiRequestSpy).toHaveBeenCalledWith(
      '/api/notifications?limit=10&offset=0&status=unread',
      { method: 'GET' },
      expect.any(Object)
    )
    expect(result.unreadCount).toBe(0)
  })

  it('gọi GET /api/notifications/unread-count trả về số thông báo chưa đọc', async () => {
    vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
      data: { unreadCount: 5 },
    })

    const count = await notificationApi.getUnreadCount()
    expect(count).toBe(5)
  })

  it('gọi PATCH /api/notifications/:id/read để đánh dấu 1 thông báo đã đọc', async () => {
    const mockItem = {
      id: 'notif-1',
      userId: 'user-1',
      actorUserId: null,
      type: 'due_soon' as const,
      title: 'Hạn chót',
      message: 'Sắp tới hạn',
      boardId: null,
      cardId: null,
      commentId: null,
      isRead: true,
      readAt: '2026-11-24T10:00:00.000Z',
      createdAt: '2026-11-24T09:00:00.000Z',
    }

    vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
      data: mockItem,
    })

    const updated = await notificationApi.markAsRead('notif-1')
    expect(updated?.isRead).toBe(true)
  })

  it('gọi PATCH /api/notifications/read-all để đánh dấu tất cả đã đọc', async () => {
    vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
      data: { updatedCount: 4 },
    })

    const res = await notificationApi.markAllAsRead()
    expect(res.updatedCount).toBe(4)
  })

  it('hoạt động trơn tru trong Mock Mode', async () => {
    vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(true)

    const list = await notificationApi.getNotifications({ limit: 10 })
    expect(list.items.length).toBeGreaterThan(0)

    const unread = await notificationApi.getUnreadCount()
    expect(typeof unread).toBe('number')

    const markedAll = await notificationApi.markAllAsRead()
    expect(typeof markedAll.updatedCount).toBe('number')
  })

  it('truyền onUnauthorized xóa phiên đồng bộ mà không gọi logout API', async () => {
    const { useAuthStore } = await import('../../auth/stores/useAuthStore')
    const logoutSpy = vi.spyOn(useAuthStore.getState(), 'logout').mockResolvedValue()
    useAuthStore.setState({
      user: { id: 'u-1', name: 'User', email: 'u@example.test' },
      token: 'old-token',
      isAuthenticated: true,
    })

    const apiRequestSpy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
      data: { unreadCount: 1 },
    })

    await notificationApi.getUnreadCount()
    const options = apiRequestSpy.mock.calls[0]?.[2] as { onUnauthorized?: () => void } | undefined
    options?.onUnauthorized?.()

    expect(logoutSpy).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })
})
