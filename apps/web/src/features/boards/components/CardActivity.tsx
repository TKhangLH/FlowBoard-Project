import { useState, type ReactNode } from 'react'
import type { BoardCardItem } from '../types/board.types'
import { CardActivityLog } from '../activity/CardActivityLog'

export function CardActivity({ card, activityRevision, children }: {
  card: BoardCardItem
  activityRevision: number
  children?: ReactNode
}) {
  const [showDetails, setShowDetails] = useState(false)

  return <section id="card-activity" aria-label="Hoạt động" className="space-y-3">
    <header className="flex items-center justify-between gap-3">
      <h3 className="font-semibold">Hoạt động</h3>
      <button
        type="button"
        className="rounded px-2 py-1 text-xs text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] hover:text-[var(--clr-text)]"
        aria-expanded={showDetails}
        onClick={() => setShowDetails(value => !value)}
      >
        {showDetails ? 'Ẩn chi tiết' : 'Hiện chi tiết'}
      </button>
    </header>
    {children}
    {showDetails && <CardActivityLog key={activityRevision} cardId={card.id} />}
  </section>
}
