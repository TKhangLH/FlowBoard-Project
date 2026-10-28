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
      className="flex h-full min-h-28 w-full min-w-0 flex-col items-start gap-3 rounded-xl border border-[#2a3342] bg-[#161c26] p-4 text-left transition-colors hover:border-[#3b475a] hover:bg-[#1b2230] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
    >
      <span className="h-1 w-8 rounded-full bg-indigo-400" aria-hidden="true" />
      <span className="max-w-full text-base font-semibold leading-snug text-gray-50 [overflow-wrap:anywhere]">
        {board.name}
      </span>
      <span className="mt-auto flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-400">
        <span>{board.lists.length} danh sách</span>
        <span>{countCards(board)} thẻ</span>
      </span>
    </button>
  )
}
