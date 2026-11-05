import { useEffect, useState } from 'react'
import { getCardActivities, type ActivityLogDto } from './activityApi'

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
    {loading && <p role="status">Đang tải nhật ký hoạt động…</p>}
    {error && <div>
      <p role="alert">Không thể tải nhật ký hoạt động.</p>
      <button type="button" className="label-button" onClick={() => {
        setError(false); setLoading(true); setAttempt(value => value + 1)
      }}>Thử lại</button>
    </div>}
    {!loading && !error && !activities.length && <p>Chưa có hoạt động.</p>}
    {!!activities.length && <ol className="space-y-3">
      {activities.map(activity => <li key={activity.id} className="space-y-1 [overflow-wrap:anywhere]">
        <p className="text-sm font-semibold">{activity.actorName}</p>
        <p className="text-sm whitespace-pre-wrap">{activity.content}</p>
        <time className="text-xs text-slate-500" dateTime={activity.createdAt}>
          {new Date(activity.createdAt).toLocaleString('vi-VN')}
        </time>
      </li>)}
    </ol>}
  </section>
}
