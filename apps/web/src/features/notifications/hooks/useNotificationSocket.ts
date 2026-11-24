import { useEffect } from 'react'
import { wsService } from '../../../shared/services/websocket'
import { isMockMode } from '../../../dataMode'
import { useNotificationStore } from '../stores/useNotificationStore'
import type { InAppNotificationDto } from '../types/notification.types'

interface NotificationNewPayload {
  type?: string
  notification: InAppNotificationDto
  unreadCount?: number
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

export function useNotificationSocket(enabled = true) {
  useEffect(() => {
    if (!enabled || isMockMode()) return

    // Đảm bảo WebSocket kết nối để nhận thông báo người dùng
    wsService.connect()

    const unsubNew = wsService.on<NotificationNewPayload>('notification:new', (data) => {
      if (data?.notification) {
        useNotificationStore
          .getState()
          .handleNewNotification(data.notification, data.unreadCount)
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

    const unsubReconnected = wsService.on('connection:reconnected', () => {
      // Khi kết nối lại (Render ngủ thức dậy hoặc rớt mạng nối lại), đồng bộ lại unreadCount
      void useNotificationStore.getState().fetchUnreadCount()
    })

    return () => {
      unsubNew()
      unsubRead()
      unsubReadAll()
      unsubReconnected()
    }
  }, [enabled])
}
