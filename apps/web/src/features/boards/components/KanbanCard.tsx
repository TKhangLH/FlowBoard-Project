import type { BoardCardItem } from '../types/board.types'

interface KanbanCardProps {
  card: BoardCardItem
}

export function KanbanCard({ card }: KanbanCardProps) {
  return (
    <li
      className="rounded-lg border p-3 text-sm leading-snug shadow-sm [overflow-wrap:anywhere]"
      style={{
        backgroundColor: 'var(--clr-surface-card)',
        borderColor: 'var(--clr-border)',
        color: 'var(--clr-text)',
      }}
    >
      {card.title}
    </li>
  )
}
