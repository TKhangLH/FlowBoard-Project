import { UserAvatar } from '../components/UserAvatar'
import type { ActivityLogDto } from './activityApi'

export function ActivityEntry({ activity }: { activity: ActivityLogDto }) {
  return <li className="card-activity-entry flex items-start gap-2.5 [overflow-wrap:anywhere]">
    <UserAvatar name={activity.actorName} avatarUrl={activity.actorAvatarUrl} sizeClassName="h-7 w-7" className="text-[11px]" />
    <div className="min-w-0 flex-1 text-sm">
      <div className="mb-0.5 flex flex-wrap items-center gap-x-2">
        <strong className="font-semibold">{activity.actorName}</strong>
        <time className="text-xs text-[var(--clr-text-muted)]" dateTime={activity.createdAt}>
          {new Date(activity.createdAt).toLocaleString('vi-VN')}
        </time>
      </div>
      <p className="whitespace-pre-wrap text-[var(--clr-text-muted)]">{activity.content}</p>
    </div>
  </li>
}

export function ActivityStatus({ loading, error, reload }: { loading: boolean; error?: unknown; reload: () => void }) {
  if (loading) return <div role="status" aria-label="Đang tải hoạt động" className="space-y-2">
    <div className="h-4 w-1/3 animate-pulse rounded bg-[var(--clr-surface-badge)]" />
    <div className="h-12 animate-pulse rounded-lg bg-[var(--clr-surface-badge)]" />
  </div>
  if (!error) return null
  return <p role="alert" className="text-xs text-[var(--clr-text-muted)]">Không tải được hoạt động ·{' '}
    <button type="button" className="underline underline-offset-2" onClick={reload}>Thử lại</button>
  </p>
}
