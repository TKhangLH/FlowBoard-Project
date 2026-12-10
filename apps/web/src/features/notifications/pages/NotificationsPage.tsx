import { useEffect } from 'react'
import { ArrowLeft, CheckCheck, Inbox } from 'lucide-react'
import { AppHeader, PageContainer, PageHeading } from '../../../shared'
import { useNotificationStore } from '../stores/useNotificationStore'
import { NotificationItem } from '../components/NotificationItem'
import { useNotificationSocket } from '../hooks/useNotificationSocket'
import { navigateSearchPath } from '../../search/searchNavigation'

interface NotificationsPageProps {
  onBack?: () => void
}

export function NotificationsPage({ onBack }: NotificationsPageProps) {
  useNotificationSocket(true, true)
  const notifications = useNotificationStore((state) => state.notifications)
  const unreadCount = useNotificationStore((state) => state.unreadCount)
  const isLoading = useNotificationStore((state) => state.isLoading)
  const hasMore = useNotificationStore((state) => state.hasMore)
  const filter = useNotificationStore((state) => state.filter)
  const setFilter = useNotificationStore((state) => state.setFilter)
  const fetchNotifications = useNotificationStore((state) => state.fetchNotifications)
  const loadMore = useNotificationStore((state) => state.loadMore)
  const markAllAsRead = useNotificationStore((state) => state.markAllAsRead)

  useEffect(() => {
    void fetchNotifications(true)
  }, [fetchNotifications])

  const handleBack = () => {
    if (onBack) {
      onBack()
    } else {
      navigateSearchPath('/')
    }
  }

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ backgroundColor: 'var(--clr-bg)', color: 'var(--clr-text)' }}
    >
      <AppHeader badge="Thông báo">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--clr-surface-hover)]"
          style={{
            borderColor: 'var(--clr-border)',
            backgroundColor: 'var(--clr-surface-page)',
            color: 'var(--clr-text-muted)',
          }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Quay lại</span>
        </button>
      </AppHeader>

      <PageContainer width="contained" className="flex-1 py-8">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <PageHeading
            title="Trung tâm thông báo"
            description="Xem lại các cập nhật, phân công thẻ, bình luận và hạn chót của bạn"
          />

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void markAllAsRead()}
              className="inline-flex items-center gap-1.5 self-start rounded-lg border px-3.5 py-2 text-xs font-medium hover:bg-[var(--clr-accent-soft-bg)] transition-colors"
              style={{
                borderColor: 'var(--clr-border)',
                backgroundColor: 'var(--clr-surface-page)',
                color: 'var(--clr-link)',
              }}
            >
              <CheckCheck className="h-4 w-4" />
              <span>Đánh dấu tất cả đã đọc</span>
            </button>
          )}
        </div>

        {/* Filter Tabs */}
        <div
          className="mb-6 flex flex-wrap items-center gap-2 border-b pb-2"
          style={{ borderColor: 'var(--clr-border)' }}
        >
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'unread', label: `Chưa đọc ${unreadCount > 0 ? `(${unreadCount})` : ''}` },
              { id: 'read', label: 'Đã đọc' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                filter === tab.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-[var(--clr-text-muted)] hover:text-[var(--clr-text)] hover:bg-[var(--clr-surface-hover)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* List Container */}
        <div
          className="rounded-xl border shadow-sm overflow-hidden"
          style={{
            borderColor: 'var(--clr-border)',
            backgroundColor: 'var(--clr-surface-page)',
          }}
        >
          {isLoading && notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center text-[var(--clr-text-muted)]">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent mb-3" />
              <p role="status" className="sr-only">Đang tải danh sách thông báo...</p>
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center text-[var(--clr-text-muted)]">
              <Inbox className="h-10 w-10 text-slate-500 mb-3 stroke-[1.5]" />
              <p className="text-sm font-medium">Không có thông báo nào</p>
              <p className="text-xs text-[var(--clr-text-muted)] mt-1">
                {filter === 'unread'
                  ? 'Bạn đã đọc hết mọi thông báo.'
                  : 'Các thông báo mới về thẻ và dự án sẽ xuất hiện tại đây.'}
              </p>
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--clr-border)' }}>
              {notifications.map((item) => (
                <NotificationItem key={item.id} notification={item} allowDelete />
              ))}
            </div>
          )}
        </div>

        {/* Load more */}
        {hasMore && (
          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={isLoading}
              className="inline-flex items-center gap-2 rounded-lg border px-5 py-2 text-xs font-medium text-[var(--clr-text-muted)] hover:text-[var(--clr-text)] hover:bg-[var(--clr-surface-hover)] disabled:opacity-50 transition-colors"
              style={{
                borderColor: 'var(--clr-border)',
                backgroundColor: 'var(--clr-surface-page)',
              }}
            >
              {isLoading ? (
                <>
                  <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
                  <span>Đang tải thêm...</span>
                </>
              ) : (
                <span>Tải thêm thông báo cũ hơn</span>
              )}
            </button>
          </div>
        )}
      </PageContainer>
    </div>
  )
}
