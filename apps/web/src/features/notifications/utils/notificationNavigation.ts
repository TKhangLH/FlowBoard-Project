import { useNotificationStore } from '../stores/useNotificationStore'
import { useBoardStore } from '../../boards/stores/useBoardStore'
import { isMockMode } from '../../../dataMode'
import type { InAppNotificationDto } from '../types/notification.types'

export function navigateToNotification(notification: InAppNotificationDto, onDone?: () => void) {
  // 1. Luôn đánh dấu đã đọc
  if (!notification.isRead) {
    void useNotificationStore.getState().markAsRead(notification.id)
  }

  onDone?.()

  // 2. Xác định đích đến
  if (notification.boardId) {
    // Nếu board đã có nhưng lists chưa load, load trước
    const board = useBoardStore.getState().boards.find((b) => b.id === notification.boardId)
    if (board && board.lists.length === 0 && !isMockMode()) {
      void useBoardStore.getState().fetchBoardListsById(notification.boardId)
    }

    const query = new URLSearchParams()
    if (notification.cardId) {
      query.set('cardId', notification.cardId)
    }
    if (notification.commentId) {
      query.set('commentId', notification.commentId)
    }

    const queryString = query.toString()
    const targetUrl = `/boards/${notification.boardId}${queryString ? `?${queryString}` : ''}`

    window.history.pushState(null, '', targetUrl)
    window.dispatchEvent(new PopStateEvent('popstate'))
    return
  }

  // 3. Fallback cho invitation không kèm boardId cụ thể
  window.history.pushState(null, '', '/')
  window.dispatchEvent(new PopStateEvent('popstate'))
}
