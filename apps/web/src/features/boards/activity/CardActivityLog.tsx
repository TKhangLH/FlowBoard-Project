import { useEffect, useState } from 'react'
import { getCardActivities, type ActivityLogDto } from './activityApi'
import { UserAvatar } from '../components/UserAvatar'

export function CardActivityLog({ cardId }: { cardId: string }) {
  return <ActivityLogContent key={cardId} cardId={cardId} />
}

function ActivityLogContent({ cardId }: { cardId: string }) {
  const [activities, setActivities] = useState<ActivityLogDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    const controller = new AbortController()
    void getCardActivities(cardId, controller.signal).then(items => {
      if (current) { setActivities(items); setLoading(false) }
    }).catch(() => {
      if (current) { setError(true); setLoading(false) }
    })
    return () => { current = false; controller.abort() }
  }, [cardId, attempt])

  return <section aria-label="Nhật ký hoạt động" className="mt-6 space-y-3" aria-busy={loading}>
    <h3 className="font-semibold">Nhật ký hoạt động</h3>
    {loading && <div role="status" aria-label="Đang tải hoạt động" className="space-y-2">
      <div className="h-4 w-1/3 animate-pulse rounded bg-[var(--clr-surface-badge)]" />
      <div className="h-12 animate-pulse rounded-lg bg-[var(--clr-surface-badge)]" />
    </div>}
    {error && <p role="alert" className="text-xs text-[var(--clr-text-muted)]">
      Không tải được hoạt động · <button type="button" className="underline underline-offset-2" aria-label="Thử lại" onClick={() => {
        setError(false); setLoading(true); setAttempt(value => value + 1)
      }}>Thử lại</button>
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
