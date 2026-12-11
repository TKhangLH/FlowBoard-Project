import { useNotificationStore } from '../stores/useNotificationStore'
import { pushLocation } from '../../../shared/navigation'
import type { InAppNotificationDto } from '../types/notification.types'

export function navigateToNotification(notification: InAppNotificationDto, onDone?: () => void) {
  // 1. Luôn đánh dấu đã đọc
  if (!notification.isRead) {
    void useNotificationStore.getState().markAsRead(notification.id)
  }

  onDone?.()

  // 2. Xác định đích đến
  if (notification.boardId) {
    const query = new URLSearchParams()
    if (notification.cardId) {
      query.set('cardId', notification.cardId)
    }
    if (notification.commentId) {
      query.set('commentId', notification.commentId)
    }

    const queryString = query.toString()
    const targetUrl = `/boards/${notification.boardId}${queryString ? `?${queryString}` : ''}`

    pushLocation(targetUrl)
    return
  }

  // 3. Fallback cho invitation không kèm boardId cụ thể
  pushLocation('/')
}
