import { useId, useState } from 'react'
import { UserCheck, MessageSquare, AtSign, Mail, Clock, AlertTriangle, Trash2 } from 'lucide-react'
import type { InAppNotificationDto, InAppNotificationType } from '../types/notification.types'
import { formatNotificationTime } from '../utils/notificationFormat'
import { navigateToNotification } from '../utils/notificationNavigation'
import { useNotificationStore } from '../stores/useNotificationStore'

interface NotificationItemProps {
  notification: InAppNotificationDto
  onSelect?: () => void
  allowDelete?: boolean
}

const statusLabels = {
  assignment_removed: 'Bạn không còn được gán vào thẻ này',
  mention_removed: 'Lượt nhắc đã được gỡ',
}

function getNotificationIcon(type: InAppNotificationType) {
  switch (type) {
    case 'card_assigned':
      return {
        icon: UserCheck,
        className: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
      }
    case 'card_comment':
      return {
        icon: MessageSquare,
        className: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
      }
    case 'comment_mention':
      return {
        icon: AtSign,
        className: 'text-violet-400 bg-violet-500/15 border-violet-500/30',
      }
    case 'invitation':
      return {
        icon: Mail,
        className: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
      }
    case 'due_soon':
      return {
        icon: Clock,
        className: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
      }
    default:
      return {
        icon: MessageSquare,
        className: 'text-slate-400 bg-slate-500/15 border-slate-500/30',
      }
  }
}

export function NotificationItem({ notification, onSelect, allowDelete = false }: NotificationItemProps) {
  const titleId = useId()
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState(false)
  const { icon: Icon, className: iconClassName } = getNotificationIcon(notification.type)
  const isCardRelated = ['card_assigned', 'card_comment', 'comment_mention', 'due_soon'].includes(
    notification.type
  )
  const isTargetMissing = isCardRelated && !notification.cardId

  async function deleteItem() {
    if (deleting) return
    setDeleting(true)
    setDeleteError(false)
    try {
      await useNotificationStore.getState().deleteNotification(notification.id)
    } catch {
      setDeleteError(true)
    } finally {
      setDeleting(false)
    }
  }

  const handleClick = () => {
    if (isTargetMissing) {
      if (!notification.isRead) {
        void useNotificationStore.getState().markAsRead(notification.id)
      }
      onSelect?.()
      return
    }
    navigateToNotification(notification, onSelect)
  }

  return (
    <div className={`group flex items-start gap-1 border-b last:border-b-0 ${notification.isRead
      ? 'hover:bg-[var(--clr-surface-hover)]' : 'hover:brightness-95'}`}
      style={{ borderColor: 'var(--clr-border)', backgroundColor: notification.isRead ? undefined : 'var(--clr-accent-soft-bg)' }}>
    <div
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          handleClick()
        }
      }}
      className="relative flex min-w-0 flex-1 cursor-pointer items-start gap-3 p-3.5 text-left"
    >
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${iconClassName}`}
        aria-hidden="true"
      >
        <Icon className="h-4 w-4" />
      </div>

      <div className="flex-1 min-w-0 pr-2">
        <div className="flex items-center justify-between gap-2 mb-1">
          <p
            id={titleId}
            className="text-xs font-semibold truncate"
            style={{ color: !notification.isRead ? 'var(--clr-accent-soft-text)' : 'var(--clr-text)' }}
          >
            {notification.title}
          </p>
          <span className="text-[11px] shrink-0 text-[var(--clr-text-muted)]">
            {formatNotificationTime(notification.updatedAt ?? notification.createdAt)}
          </span>
        </div>

        <p className="text-xs line-clamp-2 text-[var(--clr-text-muted)] leading-relaxed">
          {notification.message}
        </p>
        {notification.invalidationReason && notification.invalidationReason !== 'comment_deleted' && (
          <p className="mt-1 text-xs font-medium" style={{ color: 'var(--clr-due-upcoming-text)' }}>{statusLabels[notification.invalidationReason]}</p>
        )}

        {isTargetMissing && (
          <div
            className="mt-1.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
            style={{
              backgroundColor: 'var(--clr-due-upcoming-bg)',
              color: 'var(--clr-due-upcoming-text)',
              borderColor: 'var(--clr-due-upcoming-border)',
            }}
          >
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span>Thẻ không còn tồn tại hoặc không có quyền truy cập</span>
          </div>
        )}
      </div>

      {!notification.isRead && (
        <span
          className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-500"
          title="Chưa đọc"
          aria-label="Thông báo chưa đọc"
        />
      )}
    </div>
    {allowDelete && <div className="flex shrink-0 flex-col items-end gap-1 pr-2 pt-2">
      <button type="button" aria-label="Xóa thông báo" aria-describedby={titleId} title="Xóa thông báo" disabled={deleting}
        className="rounded p-2 text-[var(--clr-text-muted)] hover:bg-rose-500/15 hover:text-rose-400 focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
        onClick={() => void deleteItem()}>
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
      {deleteError && <p role="alert" className="max-w-24 text-right text-xs text-rose-400">Chưa xóa được. Thử lại.</p>}
    </div>}
    </div>
  )
}
