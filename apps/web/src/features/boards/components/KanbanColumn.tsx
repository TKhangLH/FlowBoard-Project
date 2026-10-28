import type { BoardList } from '../types/board.types'
import { KanbanCard } from './KanbanCard'

interface KanbanColumnProps {
  list: BoardList
  /** Vị trí cột, chỉ dùng để chọn màu chấm phân biệt (không mang ý nghĩa trạng thái). */
  index: number
}

const DOT_COLORS = ['bg-indigo-400', 'bg-sky-400', 'bg-amber-400', 'bg-emerald-400', 'bg-rose-400']

export function KanbanColumn({ list, index }: KanbanColumnProps) {
  const headingId = `list-title-${list.id}`
  const dotColor = DOT_COLORS[index % DOT_COLORS.length]

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col rounded-xl border p-2.5 min-w-0"
      style={{
        backgroundColor: 'var(--clr-surface-column)',
        borderColor: 'var(--clr-border)',
      }}
    >
      <header className="mb-2.5 flex items-start justify-between gap-2 px-1.5 pt-1">
        <div className="flex min-w-0 items-start gap-2">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
          <h2
            id={headingId}
            className="min-w-0 text-sm font-semibold leading-snug [overflow-wrap:anywhere]"
            style={{ color: 'var(--clr-text)' }}
          >
            {list.title}
          </h2>
        </div>
        <span
          className="shrink-0 rounded-md px-1.5 py-0.5 text-xs tabular-nums"
          style={{
            backgroundColor: 'var(--clr-surface-badge)',
            color: 'var(--clr-text-muted)',
          }}
          aria-label={`${list.cards.length} thẻ`}
        >
          {list.cards.length}
        </span>
      </header>

      {list.cards.length === 0 ? (
        <p
          className="rounded-lg border border-dashed px-3 py-5 text-center text-sm"
          style={{
            borderColor: 'var(--clr-border-subtle)',
            color: 'var(--clr-text-muted)',
          }}
        >
          Chưa có thẻ nào.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.cards.map((card) => (
            <KanbanCard key={card.id} card={card} />
          ))}
        </ul>
      )}
    </section>
  )
}
