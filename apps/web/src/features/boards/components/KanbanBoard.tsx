import { ArrowLeft } from 'lucide-react'
import type { Board } from '../types/board.types'
import { countCards } from '../utils/boardStats'
import { KanbanColumn } from './KanbanColumn'

interface KanbanBoardProps {
  board: Board
  onBack: () => void
}

export function KanbanBoard({ board, onBack }: KanbanBoardProps) {
  return (
    <div className="min-w-0">
      <header className="mb-5 flex min-w-0 flex-col items-start gap-3">
        <button
          type="button"
          onClick={onBack}
          className="-ml-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-gray-300 transition-colors hover:bg-[#1b2230] hover:text-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Bảng công việc
        </button>
        <div className="min-w-0 max-w-full">
          <h1 className="text-2xl font-semibold leading-snug tracking-tight text-gray-50 [overflow-wrap:anywhere]">
            {board.name}
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            {board.lists.length} danh sách · {countCards(board)} thẻ
          </p>
        </div>
      </header>

      {board.lists.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#2a3342] px-4 py-12 text-center text-sm text-gray-400">
          Bảng này chưa có danh sách nào.
        </p>
      ) : (
        <div
          role="region"
          aria-label={`Các danh sách của bảng ${board.name}`}
          tabIndex={0}
          className="overflow-x-auto pb-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
        >
          <div className="flex w-max items-start gap-4">
            {board.lists.map((list, index) => (
              <KanbanColumn key={list.id} list={list} index={index} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
