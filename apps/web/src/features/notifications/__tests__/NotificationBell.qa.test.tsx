// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { NotificationBell } from '../components/NotificationBell'
import { useNotificationStore } from '../stores/useNotificationStore'
import { notificationApi } from '../api/notificationApi'
import type {
  InAppNotificationDto,
  ListNotificationsResult,
} from '../types/notification.types'

const BASE_NOTIFICATION: InAppNotificationDto = {
  id: 'notif-1',
  userId: 'user-1',
  actorUserId: 'actor-1',
  type: 'card_assigned',
  title: 'Bạn được gán vào thẻ',
  message: 'Admin đã gán bạn vào thẻ Demo',
  boardId: 'board-1',
  cardId: 'card-1',
  commentId: null,
  isRead: false,
  readAt: null,
  createdAt: '2026-11-24T10:00:00.000Z',
}

function makeNotification(
  overrides: Partial<InAppNotificationDto> = {},
): InAppNotificationDto {
  return { ...BASE_NOTIFICATION, ...overrides }
}

function makeListResult(
  items: InAppNotificationDto[],
  overrides: Partial<ListNotificationsResult> = {},
): ListNotificationsResult {
  return {
    items,
    total: items.length,
    unreadCount: items.filter((item) => !item.isRead).length,
    limit: 20,
    offset: 0,
    hasMore: false,
    ...overrides,
  }
}

function resetNotificationStore() {
  useNotificationStore.setState({
    notifications: [],
    unreadCount: 0,
    total: 0,
    hasMore: false,
    isLoading: false,
    error: null,
    filter: 'all',
  })
}

function mockUnreadCount(count: number) {
  vi.mocked(notificationApi.getUnreadCount).mockResolvedValue(count)
}

function mockNotificationList(result: ListNotificationsResult) {
  vi.mocked(notificationApi.getNotifications).mockResolvedValue(result)
}

function getBell() {
  return screen.getByRole('button', { name: /^Thông báo/ })
}

function openPopover() {
  fireEvent.click(getBell())
  return screen.getByRole('dialog', { name: 'Hộp thông báo' })
}

async function renderWithUnread(count: number) {
  mockUnreadCount(count)
  useNotificationStore.setState({ unreadCount: count })
  render(<NotificationBell />)
}

describe('Chuông thông báo - QA độc lập (black-box UI)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
    resetNotificationStore()

    // Chỉ mock ranh giới API. Test không phụ thuộc backend thật.
    vi.spyOn(notificationApi, 'getUnreadCount').mockResolvedValue(0)
    vi.spyOn(notificationApi, 'getNotifications').mockResolvedValue(makeListResult([]))
    vi.spyOn(notificationApi, 'markAsRead').mockResolvedValue(null)
    vi.spyOn(notificationApi, 'markAllAsRead').mockResolvedValue({ updatedCount: 0 })
  })

  afterEach(() => {
    cleanup()
    window.history.replaceState(null, '', '/')
  })

  describe('Hiển thị và trợ năng', () => {
    it('hiển thị nút chuông với mô tả trợ năng đầy đủ khi chưa có thông báo', () => {
      render(<NotificationBell />)

      const bell = screen.getByRole('button', { name: 'Thông báo' })
      expect(bell.getAttribute('aria-haspopup')).toBe('dialog')
      expect(bell.getAttribute('aria-expanded')).toBe('false')
      expect(bell.getAttribute('title')).toBe('Trung tâm thông báo')
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('không hiển thị badge khi không có thông báo chưa đọc', () => {
      render(<NotificationBell />)

      const bell = getBell()
      expect(within(bell).queryByText(/^\d+$/)).toBeNull()
      expect(within(bell).queryByText('99+')).toBeNull()
    })

    it.each([1, 3, 99])(
      'hiển thị badge và nhãn trợ năng chính xác với %i thông báo chưa đọc',
      (count) => {
        mockUnreadCount(count)
        useNotificationStore.setState({ unreadCount: count })

        render(<NotificationBell />)

        const bell = screen.getByRole('button', {
          name: `Thông báo, ${count} thông báo chưa đọc`,
        })
        expect(within(bell).getByText(String(count))).toBeDefined()
      },
    )

    it.each([100, 150])(
      'giới hạn badge ở "99+" khi có %i thông báo chưa đọc',
      (count) => {
        mockUnreadCount(count)
        useNotificationStore.setState({ unreadCount: count })

        render(<NotificationBell />)

        const bell = getBell()
        expect(within(bell).getByText('99+')).toBeDefined()
      },
    )

    it('ẩn badge khỏi trình đọc màn hình để tránh đọc trùng', async () => {
      await renderWithUnread(5)

      const badge = within(getBell()).getByText('5')
      expect(badge.getAttribute('aria-hidden')).toBe('true')
    })
  })

  describe('Mở và đóng hộp thông báo', () => {
    it('mở khi bấm chuông và đóng khi bấm lại', () => {
      render(<NotificationBell />)
      const bell = getBell()

      fireEvent.click(bell)
      expect(screen.getByRole('dialog', { name: 'Hộp thông báo' })).toBeDefined()
      expect(bell.getAttribute('aria-expanded')).toBe('true')

      fireEvent.click(bell)
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(bell.getAttribute('aria-expanded')).toBe('false')
    })

    it('đóng khi nhấn Escape', () => {
      render(<NotificationBell />)
      openPopover()

      fireEvent.keyDown(document, { key: 'Escape' })

      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('đóng khi bấm ra ngoài nhưng giữ mở khi bấm bên trong', () => {
      render(<NotificationBell />)
      const dialog = openPopover()

      fireEvent.mouseDown(dialog)
      expect(screen.getByRole('dialog', { name: 'Hộp thông báo' })).toBeDefined()

      fireEvent.mouseDown(document.body)
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('tải lại danh sách mới nhất mỗi lần mở hộp', async () => {
      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(notificationApi.getNotifications).toHaveBeenCalledWith(
          expect.objectContaining({ offset: 0, status: 'all' }),
        )
      })
    })
  })

  describe('Trạng thái danh sách trong hộp thông báo', () => {
    it('hiển thị trạng thái đang tải khi dữ liệu chưa về', async () => {
      let resolveList: ((value: ListNotificationsResult) => void) | undefined
      vi.mocked(notificationApi.getNotifications).mockImplementationOnce(
        () =>
          new Promise<ListNotificationsResult>((resolve) => {
            resolveList = resolve
          }),
      )

      render(<NotificationBell />)
      openPopover()

      expect(screen.getByText('Đang tải thông báo...')).toBeDefined()

      await act(async () => {
        resolveList?.(makeListResult([]))
      })

      await waitFor(() => {
        expect(screen.getByText('Bạn chưa có thông báo nào')).toBeDefined()
      })
    })

    it('hiển thị trạng thái trống khi không có thông báo', async () => {
      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('Bạn chưa có thông báo nào')).toBeDefined()
      })
    })

    it('chỉ hiển thị tối đa 10 thông báo gần nhất', async () => {
      const items = Array.from({ length: 12 }, (_, index) =>
        makeNotification({
          id: `notif-${index + 1}`,
          title: `Mục ${index + 1}`,
          message: `Nội dung ${index + 1}`,
        }),
      )
      mockNotificationList(makeListResult(items, { total: 12, unreadCount: 12 }))

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('Mục 10')).toBeDefined()
      })
      expect(screen.queryByText('Mục 11')).toBeNull()
      expect(screen.queryByText('Mục 12')).toBeNull()
    })

    it('không hiển thị nhãn "mới" và nút đọc tất cả khi mọi thông báo đã đọc', async () => {
      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('Bạn chưa có thông báo nào')).toBeDefined()
      })
      expect(screen.queryByText('0 mới')).toBeNull()
      expect(screen.queryByRole('button', { name: /Đã đọc tất cả/ })).toBeNull()
    })

    it('hiển thị nhãn "mới" và nút đọc tất cả khi có thông báo chưa đọc', async () => {
      const items = [makeNotification({ id: 'n-1' }), makeNotification({ id: 'n-2' })]
      mockUnreadCount(2)
      mockNotificationList(makeListResult(items, { unreadCount: 2, total: 2 }))
      useNotificationStore.setState({ unreadCount: 2 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('2 mới')).toBeDefined()
      })
      expect(screen.getByRole('button', { name: /Đã đọc tất cả/ })).toBeDefined()
    })
  })

  describe('Hành động trên hộp thông báo', () => {
    it('bấm "Đã đọc tất cả" gọi API và xóa badge/dấu chưa đọc', async () => {
      const items = [makeNotification({ id: 'n-1' }), makeNotification({ id: 'n-2' })]
      mockUnreadCount(2)
      mockNotificationList(makeListResult(items, { unreadCount: 2, total: 2 }))
      const markAllSpy = vi
        .mocked(notificationApi.markAllAsRead)
        .mockResolvedValue({ updatedCount: 2 })
      useNotificationStore.setState({ unreadCount: 2 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('2 mới')).toBeDefined()
      })

      fireEvent.click(screen.getByRole('button', { name: /Đã đọc tất cả/ }))

      await waitFor(() => {
        expect(markAllSpy).toHaveBeenCalledTimes(1)
      })
      expect(screen.getByRole('button', { name: 'Thông báo' })).toBeDefined()
      expect(screen.queryByText('2 mới')).toBeNull()
      expect(screen.queryAllByLabelText('Thông báo chưa đọc')).toHaveLength(0)
    })

    it('bấm "Xem tất cả thông báo" đóng hộp và gọi callback điều hướng', () => {
      const onNavigate = vi.fn()
      render(<NotificationBell onNavigateToNotifications={onNavigate} />)
      openPopover()

      fireEvent.click(screen.getByRole('button', { name: /Xem tất cả thông báo/ }))

      expect(onNavigate).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('fallback về /notifications khi không truyền callback', () => {
      const onPopState = vi.fn()
      window.addEventListener('popstate', onPopState)

      render(<NotificationBell />)
      openPopover()

      fireEvent.click(screen.getByRole('button', { name: /Xem tất cả thông báo/ }))

      expect(window.location.pathname).toBe('/notifications')
      expect(onPopState).toHaveBeenCalledTimes(1)
      window.removeEventListener('popstate', onPopState)
    })
  })

  describe('Điều hướng từ một thông báo', () => {
    it('bấm thông báo thẻ sẽ đánh dấu đã đọc, đóng hộp và mở đúng thẻ', async () => {
      const item = makeNotification({
        id: 'n-card',
        title: 'Bạn được gán vào thẻ',
        boardId: 'board-1',
        cardId: 'card-1',
        commentId: null,
      })
      mockUnreadCount(1)
      mockNotificationList(makeListResult([item], { unreadCount: 1, total: 1 }))
      useNotificationStore.setState({ unreadCount: 1 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('Bạn được gán vào thẻ')).toBeDefined()
      })

      fireEvent.click(screen.getByText('Bạn được gán vào thẻ'))

      await waitFor(() => {
        expect(notificationApi.markAsRead).toHaveBeenCalledWith('n-card')
      })
      expect(window.location.pathname).toBe('/boards/board-1')
      expect(window.location.search).toBe('?cardId=card-1')
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('điều hướng kèm commentId khi thông báo nhắc đến trong bình luận', async () => {
      const item = makeNotification({
        id: 'n-mention',
        type: 'comment_mention',
        title: 'Bạn được nhắc đến',
        boardId: 'board-9',
        cardId: 'card-9',
        commentId: 'comment-9',
      })
      mockUnreadCount(1)
      mockNotificationList(makeListResult([item], { unreadCount: 1, total: 1 }))
      useNotificationStore.setState({ unreadCount: 1 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('Bạn được nhắc đến')).toBeDefined()
      })

      fireEvent.click(screen.getByText('Bạn được nhắc đến'))

      await waitFor(() => {
        expect(notificationApi.markAsRead).toHaveBeenCalledWith('n-mention')
      })
      expect(window.location.pathname).toBe('/boards/board-9')
      expect(window.location.search).toBe('?cardId=card-9&commentId=comment-9')
    })

    it('thông báo lời mời không có board sẽ đưa về trang chủ', async () => {
      const item = makeNotification({
        id: 'n-invite',
        type: 'invitation',
        title: 'Bạn có lời mời tham gia',
        boardId: null,
        cardId: null,
        commentId: null,
      })
      mockUnreadCount(1)
      mockNotificationList(makeListResult([item], { unreadCount: 1, total: 1 }))
      useNotificationStore.setState({ unreadCount: 1 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('Bạn có lời mời tham gia')).toBeDefined()
      })

      fireEvent.click(screen.getByText('Bạn có lời mời tham gia'))

      await waitFor(() => {
        expect(notificationApi.markAsRead).toHaveBeenCalledWith('n-invite')
      })
      expect(window.location.pathname).toBe('/')
    })

    it.each(['Enter', ' '])('kích hoạt thông báo bằng phím %s', async (key) => {
      const item = makeNotification({ id: 'n-key', title: 'Thẻ cần xem' })
      mockUnreadCount(1)
      mockNotificationList(makeListResult([item], { unreadCount: 1, total: 1 }))
      useNotificationStore.setState({ unreadCount: 1 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(screen.getByText('Thẻ cần xem')).toBeDefined()
      })

      const itemButton = screen.getByRole('button', { name: /Thẻ cần xem/ })
      fireEvent.keyDown(itemButton, { key })

      await waitFor(() => {
        expect(notificationApi.markAsRead).toHaveBeenCalledWith('n-key')
      })
      expect(window.location.pathname).toBe('/boards/board-1')
    })

    it('thông báo thẻ đã bị xóa hiển thị cảnh báo và không điều hướng', async () => {
      const item = makeNotification({
        id: 'n-missing',
        title: 'Thẻ đã bị xóa',
        boardId: 'board-1',
        cardId: null,
      })
      mockUnreadCount(1)
      mockNotificationList(makeListResult([item], { unreadCount: 1, total: 1 }))
      useNotificationStore.setState({ unreadCount: 1 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(
          screen.getByText('Thẻ không còn tồn tại hoặc không có quyền truy cập'),
        ).toBeDefined()
      })

      fireEvent.click(screen.getByText('Thẻ đã bị xóa'))

      await waitFor(() => {
        expect(notificationApi.markAsRead).toHaveBeenCalledWith('n-missing')
      })
      expect(window.location.pathname).toBe('/')
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  describe('An toàn nội dung và cập nhật realtime', () => {
    it('hiển thị tiêu đề/nội dung dạng văn bản thuần, không render HTML', async () => {
      const item = makeNotification({
        id: 'n-html',
        title: '<img src=x onerror="alert(1)">',
        message: '<b>Nội dung đậm</b>',
      })
      mockUnreadCount(1)
      mockNotificationList(makeListResult([item], { unreadCount: 1, total: 1 }))
      useNotificationStore.setState({ unreadCount: 1 })

      render(<NotificationBell />)
      openPopover()

      await waitFor(() => {
        expect(
          screen.getByText('<img src=x onerror="alert(1)">'),
        ).toBeDefined()
      })

      const dialog = screen.getByRole('dialog', { name: 'Hộp thông báo' })
      expect(dialog.querySelector('img')).toBeNull()
      expect(dialog.querySelector('b')).toBeNull()
      expect(screen.getByText('<b>Nội dung đậm</b>')).toBeDefined()
    })

    it('cập nhật badge ngay khi số chưa đọc thay đổi (realtime)', async () => {
      render(<NotificationBell />)
      await act(async () => {})

      expect(within(getBell()).queryByText('1')).toBeNull()

      act(() => {
        useNotificationStore
          .getState()
          .handleNewNotification(makeNotification({ id: 'realtime-1' }), 1)
      })

      const bell = screen.getByRole('button', {
        name: 'Thông báo, 1 thông báo chưa đọc',
      })
      expect(within(bell).getByText('1')).toBeDefined()
    })
  })
})
