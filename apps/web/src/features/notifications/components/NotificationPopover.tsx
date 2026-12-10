import { useEffect, useRef } from 'react'
import { CheckCheck, ExternalLink, Inbox } from 'lucide-react'
import { useNotificationStore } from '../stores/useNotificationStore'
import { NotificationItem } from './NotificationItem'
import { PushNotificationControl } from './PushNotificationControl'
import type { usePushNotifications } from '../hooks/usePushNotifications'

interface NotificationPopoverProps {
  isOpen: boolean
  onClose: () => void
  onViewAll: () => void
  pushNotifications: ReturnType<typeof usePushNotifications>
}

export function NotificationPopover({ isOpen, onClose, onViewAll, pushNotifications }: NotificationPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null)
  const notifications = useNotificationStore((state) => state.notifications)
  const unreadCount = useNotificationStore((state) => state.unreadCount)
  const isLoading = useNotificationStore((state) => state.isLoading)
  const markAllAsRead = useNotificationStore((state) => state.markAllAsRead)
  const fetchNotifications = useNotificationStore((state) => state.fetchNotifications)

  useEffect(() => {
    if (isOpen) {
      void fetchNotifications(true)
    }
  }, [isOpen, fetchNotifications])

  // Click outside to close
  useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        onClose()
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const displayList = notifications.slice(0, 10)

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Hộp thông báo"
      className="fixed left-4 right-4 top-[4.25rem] ml-auto max-w-sm md:absolute md:inset-x-auto md:right-0 md:top-full md:mt-2 md:w-96 md:max-w-none rounded-xl border shadow-2xl backdrop-blur-xl z-50 overflow-hidden animate-fadeIn"
      style={{
        backgroundColor: 'var(--clr-surface-header-solid)',
        borderColor: 'var(--clr-border)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: 'var(--clr-border)' }}
      >
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-[var(--clr-text)]">Thông báo</h3>
          {unreadCount > 0 && (
            <span
              className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--clr-accent-soft-bg)',
                borderColor: 'var(--clr-accent-soft-border)',
                color: 'var(--clr-accent-soft-text)',
              }}
            >
              {unreadCount} mới
            </span>
          )}
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void markAllAsRead()}
            className="inline-flex items-center gap-1 text-xs font-medium transition-colors hover:underline"
            style={{ color: 'var(--clr-link)' }}
            title="Đánh dấu tất cả thông báo là đã đọc"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>Đã đọc tất cả</span>
          </button>
        )}
      </div>

      <PushNotificationControl push={pushNotifications} />

      {/* List */}
      <div className="max-h-[380px] overflow-y-auto divide-y" style={{ borderColor: 'var(--clr-border)' }}>
        {isLoading && displayList.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-[var(--clr-text-muted)]">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent mb-2" />
            <p role="status" className="sr-only">Đang tải thông báo...</p>
          </div>
        ) : displayList.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-[var(--clr-text-muted)]">
            <Inbox className="h-8 w-8 text-slate-500 mb-2 stroke-[1.5]" />
            <p className="text-xs font-medium">Bạn chưa có thông báo nào</p>
          </div>
        ) : (
          displayList.map((item) => (
            <NotificationItem key={item.id} notification={item} onSelect={onClose} allowDelete />
          ))
        )}
      </div>

      {/* Footer */}
      <div
        className="border-t p-2 text-center bg-black/5 dark:bg-white/5"
        style={{ borderColor: 'var(--clr-border)' }}
      >
        <button
          type="button"
          onClick={() => {
            onClose()
            onViewAll()
          }}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium text-[var(--clr-text-muted)] hover:text-[var(--clr-text)] hover:bg-[var(--clr-surface-hover)] transition-colors"
        >
          <span>Xem tất cả thông báo</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
