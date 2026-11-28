import { useState, useEffect } from 'react'
import { Bell } from 'lucide-react'
import { useNotificationStore } from '../stores/useNotificationStore'
import { useNotificationSocket } from '../hooks/useNotificationSocket'
import { NotificationPopover } from './NotificationPopover'
import { usePushNotifications } from '../hooks/usePushNotifications'

interface NotificationBellProps {
  onNavigateToNotifications?: () => void
}

export function NotificationBell({ onNavigateToNotifications }: NotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false)
  const unreadCount = useNotificationStore((state) => state.unreadCount)
  const fetchUnreadCount = useNotificationStore((state) => state.fetchUnreadCount)
  const pushNotifications = usePushNotifications()

  // Kết nối socket tự động để nhận notification realtime
  useNotificationSocket(true, isOpen)

  useEffect(() => {
    void fetchUnreadCount()
  }, [fetchUnreadCount])

  const handleViewAll = () => {
    if (onNavigateToNotifications) {
      onNavigateToNotifications()
    } else {
      window.history.pushState(null, '', '/notifications')
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }

  return (
    <div className="relative inline-block text-left">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={`Thông báo${unreadCount > 0 ? `, ${unreadCount} thông báo chưa đọc` : ''}`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title="Trung tâm thông báo"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--clr-surface-hover)] focus-visible:outline-2 focus-visible:outline-indigo-500"
        style={{
          borderColor: 'var(--clr-border)',
          backgroundColor: 'var(--clr-surface-page)',
          color: 'var(--clr-text-muted)',
        }}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />

        {unreadCount > 0 && (
          <span
            className="absolute -top-1 -right-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-[var(--clr-surface-page)] animate-scaleIn"
            aria-hidden="true"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <NotificationPopover
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onViewAll={handleViewAll}
        pushNotifications={pushNotifications}
      />
    </div>
  )
}
