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
      className="group flex h-full min-h-28 w-full min-w-0 flex-col items-start gap-3 rounded-xl border border-gray-800 bg-gray-900/60 p-4 text-left backdrop-blur-sm transition-colors hover:border-indigo-500/50 hover:bg-gray-900/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
    >
      <span className="h-1 w-8 rounded-full bg-indigo-400" aria-hidden="true" />
      <span className="max-w-full text-base font-semibold leading-snug text-gray-50 [overflow-wrap:anywhere]">
        {board.name}
      </span>
      <span className="mt-auto flex w-full items-center justify-between gap-3 border-t border-gray-800/80 pt-4 text-xs text-gray-400">
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{board.lists.length} danh sách</span>
          <span>{countCards(board)} thẻ</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-400 transition-transform group-hover:translate-x-0.5">
          <span>Xem bảng</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </span>
    </button>
  )
}
