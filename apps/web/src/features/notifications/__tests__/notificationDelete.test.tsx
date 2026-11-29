// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { NotificationItem } from '../components/NotificationItem'
import { notificationApi } from '../api/notificationApi'
import { useNotificationStore } from '../stores/useNotificationStore'
import type { InAppNotificationDto } from '../types/notification.types'

const item: InAppNotificationDto = {
  id: 'synthetic-dismiss', userId: 'viewer', actorUserId: null, type: 'card_assigned',
  title: 'Thẻ đã mất', message: 'Thông báo thử nghiệm', boardId: null, cardId: null,
  commentId: null, isRead: false, readAt: null, createdAt: '2026-11-01T00:00:00.000Z',
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useNotificationStore.setState({ notifications: [], total: 0, unreadCount: 0, hasMore: false })
})

it('keeps the notification on failure, then removes it and updates the unread count without opening it', async () => {
  const remove = vi.spyOn(notificationApi, 'deleteNotification').mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce()
  const count = vi.spyOn(notificationApi, 'getUnreadCount').mockResolvedValue(0)
  const onSelect = vi.fn()
  useNotificationStore.setState({ notifications: [item], total: 1, unreadCount: 1 })
  function List() {
    const notifications = useNotificationStore(state => state.notifications)
    return notifications.map(notification => <NotificationItem key={notification.id} notification={notification} onSelect={onSelect} allowDelete />)
  }
  render(<List />)
  const removeButton = screen.getByRole('button', { name: 'Xóa thông báo', description: item.title })
  fireEvent.click(removeButton)
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByText(item.message)).toBeTruthy()
  expect(useNotificationStore.getState().unreadCount).toBe(1)

  fireEvent.click(removeButton)
  await waitFor(() => expect(screen.queryByText(item.message)).toBeNull())
  expect(remove).toHaveBeenCalledTimes(2)
  expect(onSelect).not.toHaveBeenCalled()
  expect(count).toHaveBeenCalledTimes(1)
  expect(useNotificationStore.getState().unreadCount).toBe(0)
  act(() => useNotificationStore.getState().handleNewNotification(item, 1))
  expect(screen.queryByText(item.message)).toBeNull()
})
