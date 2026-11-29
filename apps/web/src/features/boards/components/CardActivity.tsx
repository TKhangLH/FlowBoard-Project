import { useState, type ReactNode } from 'react'
import { MessageSquareText } from 'lucide-react'
import type { Board, BoardCardItem } from '../types/board.types'
import { ActivityEntry, ActivityStatus } from '../activity/ActivityEntry'
import { useCardActivity } from '../activity/useCardActivity'
import { CardComments } from '../comments/CardComments'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useCardSession } from '../useCardResource'

interface CardActivityProps {
  board?: Board
  card: BoardCardItem
  activityRevision: number
  children?: ReactNode
}

export function CardActivity(props: CardActivityProps) {
  const session = useCardSession()
  return <ActivityPane key={`${props.card.id}:${session}`} {...props} />
}

function ActivityPane({ board, card, activityRevision, children }: CardActivityProps) {
  const [showDetails, setShowDetails] = useState(false)
  const hasUser = useAuthStore(state => Boolean(state.user?.id))
  const activity = useCardActivity(card.id, activityRevision, showDetails)

  return <section id="card-activity" aria-label="Hoạt động" className="card-activity-pane">
    <header className="card-activity-heading flex items-center justify-between gap-2">
      <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold"><MessageSquareText className="h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" /> Bình luận và hoạt động</h3>
      <button
        type="button"
        className="board-tool-button shrink-0"
        aria-expanded={showDetails}
        onClick={() => setShowDetails(value => !value)}
      >
        {showDetails ? 'Ẩn chi tiết' : 'Hiện chi tiết'}
      </button>
    </header>
    {board && hasUser ? <CardComments board={board} card={card} activity={showDetails ? activity : undefined} />
      : showDetails && <div className="card-activity-timeline" role="region" aria-label="Nhật ký hoạt động" tabIndex={0}>
        <ActivityStatus {...activity} />
        {!activity.loading && !activity.error && !activity.data?.length && <p>Chưa có hoạt động.</p>}
        <ol className="space-y-4">{activity.data?.map(item => <ActivityEntry key={item.id} activity={item} />)}</ol>
      </div>}
    {children}
  </section>
}
