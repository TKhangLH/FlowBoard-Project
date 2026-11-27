// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { NotificationItem } from '../components/NotificationItem'
import { useNotificationStore } from '../stores/useNotificationStore'
import * as navigationUtils from '../utils/notificationNavigation'
import type { InAppNotificationDto } from '../types/notification.types'

describe('NotificationItem', () => {
  const cardNotification: InAppNotificationDto = {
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
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('khi isTargetMissing (cardId == null trên card-related notification), click chỉ markAsRead và không navigate', () => {
    const missingCardNotification: InAppNotificationDto = {
      ...cardNotification,
      cardId: null,
    }

    const markSpy = vi.spyOn(useNotificationStore.getState(), 'markAsRead').mockResolvedValue()
    const navSpy = vi.spyOn(navigationUtils, 'navigateToNotification')
    const onSelect = vi.fn()

    render(<NotificationItem notification={missingCardNotification} onSelect={onSelect} />)

    const item = screen.getByRole('button')
    fireEvent.click(item)

    expect(markSpy).toHaveBeenCalledWith('n-1')
    expect(navSpy).not.toHaveBeenCalled()
    expect(onSelect).toHaveBeenCalled()
  })

  it('khi target hợp lệ, click gọi navigateToNotification', () => {
    const navSpy = vi.spyOn(navigationUtils, 'navigateToNotification').mockImplementation(() => {})
    const onSelect = vi.fn()

    render(<NotificationItem notification={cardNotification} onSelect={onSelect} />)

    const item = screen.getByRole('button')
    fireEvent.click(item)

    expect(navSpy).toHaveBeenCalledWith(cardNotification, onSelect)
  })

  it.each([
    ['assignment_removed', 'Bạn không còn được gán vào thẻ này'],
    ['mention_removed', 'Lượt nhắc đã được gỡ'],
  ] as const)('hiển thị trạng thái của mục đã đọc khi %s', (invalidationReason, label) => {
    render(<NotificationItem notification={{ ...cardNotification, isRead: true, invalidationReason }} />)
    expect(screen.getByText(label)).toBeTruthy()
    expect(screen.queryByLabelText('Thông báo chưa đọc')).toBeNull()
  })
})
