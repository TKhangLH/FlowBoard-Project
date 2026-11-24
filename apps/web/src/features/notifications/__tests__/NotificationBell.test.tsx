// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { NotificationBell } from '../components/NotificationBell'
import { useNotificationStore } from '../stores/useNotificationStore'
import { notificationApi } from '../api/notificationApi'
import type { InAppNotificationDto } from '../types/notification.types'

describe('NotificationBell & Popover', () => {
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

  afterEach(() => {
    cleanup()
  })

  it('Scenario 7: Hiển thị chuông và badge số lượng chưa đọc', () => {
    useNotificationStore.setState({ unreadCount: 3 })

    render(<NotificationBell />)

    const bellButton = screen.getByRole('button', { name: /Thông báo/i })
    expect(bellButton).toBeDefined()
    expect(screen.getByText('3')).toBeDefined()
  })

  it('Ẩn badge khi unreadCount = 0', () => {
    useNotificationStore.setState({ unreadCount: 0 })

    render(<NotificationBell />)

    expect(screen.queryByText('0')).toBeNull()
  })

  it('Hiển thị 99+ khi số lượng vượt quá 99', () => {
    useNotificationStore.setState({ unreadCount: 150 })

    render(<NotificationBell />)

    expect(screen.getByText('99+')).toBeDefined()
  })

  it('Mở Popover khi click vào chuông và hiển thị thông báo', async () => {
    const mockItem: InAppNotificationDto = {
      id: 'notif-pop-1',
      userId: 'u-1',
      actorUserId: 'u-2',
      type: 'card_assigned',
      title: 'Bạn được gán vào thẻ mới',
      message: 'Admin đã gán bạn vào thẻ Test',
      boardId: 'b-1',
      cardId: 'c-1',
      commentId: null,
      isRead: false,
      readAt: null,
      createdAt: new Date().toISOString(),
    }

    vi.spyOn(notificationApi, 'getNotifications').mockResolvedValueOnce({
      items: [mockItem],
      total: 1,
      unreadCount: 1,
      limit: 20,
      offset: 0,
      hasMore: false,
    })

    render(<NotificationBell />)

    const bellButton = screen.getByRole('button', { name: /Thông báo/i })
    fireEvent.click(bellButton)

    // Popover mở ra
    expect(screen.getByRole('dialog', { name: 'Hộp thông báo' })).toBeDefined()
    await waitFor(() => {
      expect(screen.getByText('Bạn được gán vào thẻ mới')).toBeDefined()
      expect(screen.getByText('Admin đã gán bạn vào thẻ Test')).toBeDefined()
    })
  })

  it('Scenario 8: Bấm "Xem tất cả thông báo" kích hoạt callback điều hướng', () => {
    const navigateSpy = vi.fn()

    render(<NotificationBell onNavigateToNotifications={navigateSpy} />)

    const bellButton = screen.getByRole('button', { name: /Thông báo/i })
    fireEvent.click(bellButton)

    const viewAllBtn = screen.getByRole('button', { name: /Xem tất cả thông báo/i })
    fireEvent.click(viewAllBtn)

    expect(navigateSpy).toHaveBeenCalled()
  })
})
