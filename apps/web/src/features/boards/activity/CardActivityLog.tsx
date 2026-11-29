import { useCallback } from 'react'
import { getCardActivities } from './activityApi'
import { UserAvatar } from '../components/UserAvatar'
import { useBoardViewCache } from '../boardViewCacheState'
import { useCardResource, useCardSession } from '../useCardResource'

export function CardActivityLog({ cardId, revision = 0 }: { cardId: string; revision?: number }) {
  const session = useCardSession()
  return <ActivityLogContent key={`${cardId}:${session}`} cardId={cardId} revision={revision} />
}

function ActivityLogContent({ cardId, revision }: { cardId: string; revision: number }) {
  const cache = useBoardViewCache()?.activities
  const read = useCallback((signal: AbortSignal) => getCardActivities(cardId, signal), [cardId])
  const { data: activities = [], loading, error, reload } = useCardResource(cache, cardId, read, revision)

  return <section aria-label="Nhật ký hoạt động" className="mt-6 space-y-3" aria-busy={loading}>
    <h3 className="font-semibold">Nhật ký hoạt động</h3>
    {loading && <div role="status" aria-label="Đang tải hoạt động" className="space-y-2">
      <div className="h-4 w-1/3 animate-pulse rounded bg-[var(--clr-surface-badge)]" />
      <div className="h-12 animate-pulse rounded-lg bg-[var(--clr-surface-badge)]" />
    </div>}
    {!!error && <p role="alert" className="text-xs text-[var(--clr-text-muted)]">
      Không tải được hoạt động · <button type="button" className="underline underline-offset-2" aria-label="Thử lại" onClick={reload}>Thử lại</button>
    </p>}
    {!loading && !error && !activities.length && <p>Chưa có hoạt động.</p>}
    {!!activities.length && <ol className="space-y-3">
      {activities.map(activity => (
        <li key={activity.id} className="flex items-start gap-2.5 [overflow-wrap:anywhere]">
          <UserAvatar name={activity.actorName} avatarUrl={activity.actorAvatarUrl} sizeClassName="h-7 w-7" className="text-[11px]" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-sm font-semibold">{activity.actorName}</p>
            <p className="text-sm whitespace-pre-wrap">{activity.content}</p>
            <time className="text-xs text-slate-500" dateTime={activity.createdAt}>
              {new Date(activity.createdAt).toLocaleString('vi-VN')}
            </time>
          </div>
        </li>
      ))}
    </ol>}
  </section>
}
