import { useEffect } from 'react'
import { wsService } from '../../../shared/services/websocket'
import { isMockMode } from '../../../dataMode'
import { useNotificationStore } from '../stores/useNotificationStore'
import type { InAppNotificationDto } from '../types/notification.types'

interface NotificationNewPayload {
  type?: string
  notification: InAppNotificationDto
  unreadCount?: number
  isGroupedUpdate?: boolean
  timestamp?: string
}

interface NotificationReadPayload {
  type?: string
  notificationId: string
  unreadCount?: number
  timestamp?: string
}

interface NotificationReadAllPayload {
  type?: string
  unreadCount?: number
  timestamp?: string
}

interface NotificationChangedPayload {
  items: Array<{ id: string; revision: number }>
}

export function useNotificationSocket(enabled = true, listVisible = false) {
  useEffect(() => {
    if (!enabled || isMockMode()) return

    // Đảm bảo WebSocket kết nối để nhận thông báo người dùng
    wsService.connect()

    const unsubNew = wsService.on<NotificationNewPayload>('notification:new', (data) => {
      if (data?.notification) {
        useNotificationStore
          .getState()
          .handleNewNotification(data.notification, data.unreadCount, data.isGroupedUpdate)
      }
    })

    const unsubRead = wsService.on<NotificationReadPayload>('notification:read', (data) => {
      if (data?.notificationId) {
        useNotificationStore
          .getState()
          .handleNotificationRead(data.notificationId, data.unreadCount)
      }
    })

    const unsubReadAll = wsService.on<NotificationReadAllPayload>('notification:read_all', (data) => {
      useNotificationStore
        .getState()
        .handleNotificationReadAll(data?.unreadCount ?? 0)
    })

    const unsubDeleted = wsService.on<{ notificationId: string }>('notification:deleted', (data) => {
      if (data?.notificationId) useNotificationStore.getState().handleNotificationDeleted(data.notificationId)
    })

    const unsubChanged = wsService.on<NotificationChangedPayload>('notification:changed', (data) => {
      if (data?.items?.length) {
        void useNotificationStore.getState().handleNotificationChanges(data.items, listVisible)
      }
    })

    const unsubReconnected = wsService.on('connection:reconnected', () => {
      const store = useNotificationStore.getState()
      if (listVisible) {
        void store.fetchNotifications(true)
      } else {
        void store.fetchUnreadCount()
      }
    })

    return () => {
      unsubNew()
      unsubRead()
      unsubReadAll()
      unsubDeleted()
      unsubChanged()
      unsubReconnected()
    }
  }, [enabled, listVisible])
}
