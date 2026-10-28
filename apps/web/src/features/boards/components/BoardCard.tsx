import { ArrowRight } from 'lucide-react'
import type { Board } from '../types/board.types'
import { countCards } from '../utils/boardStats'

interface BoardCardProps {
  board: Board
  onSelect: (boardId: string) => void
}

export function BoardCard({ board, onSelect }: BoardCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(board.id)}
      className="group flex h-full min-h-28 w-full min-w-0 flex-col items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
      style={{
        backgroundColor: 'var(--clr-surface-card)',
        borderColor: 'var(--clr-border)',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = 'var(--clr-surface-hover)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = 'var(--clr-surface-card)'
      }}
    >
      <span className="h-1 w-8 rounded-full bg-indigo-500" aria-hidden="true" />
      <span
        className="max-w-full text-base font-semibold leading-snug [overflow-wrap:anywhere]"
        style={{ color: 'var(--clr-text)' }}
      >
        {board.name}
      </span>
      <span
        className="mt-auto flex w-full items-center justify-between gap-3 border-t pt-4 text-xs"
        style={{
          borderColor: 'var(--clr-border)',
          color: 'var(--clr-text-muted)',
        }}
      >
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{board.lists.length} danh sách</span>
          <span>{countCards(board)} thẻ</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-500 transition-transform group-hover:translate-x-0.5">
          <span>Xem bảng</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </span>
    </button>
  )
}
