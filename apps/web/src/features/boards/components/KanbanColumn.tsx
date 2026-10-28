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
      className="flex w-[19rem] shrink-0 flex-col rounded-xl border border-[#232c3a] bg-[#151b24] p-2.5"
    >
      <header className="mb-2.5 flex items-start justify-between gap-2 px-1.5 pt-1">
        <div className="flex min-w-0 items-start gap-2">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
          <h2
            id={headingId}
            className="min-w-0 text-sm font-semibold leading-snug text-gray-100 [overflow-wrap:anywhere]"
          >
            {list.title}
          </h2>
        </div>
        <span
          className="shrink-0 rounded-md bg-[#212a38] px-1.5 py-0.5 text-xs tabular-nums text-gray-300"
          aria-label={`${list.cards.length} thẻ`}
        >
          {list.cards.length}
        </span>
      </header>

      {list.cards.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#2a3342] px-3 py-5 text-center text-sm text-gray-400">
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
