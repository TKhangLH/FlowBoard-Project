import { ArrowLeft, Shield } from 'lucide-react'
import type { Board } from '../types/board.types'
import { countCards } from '../utils/boardStats'
import { KanbanColumn } from './KanbanColumn'
import { PageHeading } from '../../../shared'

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

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between w-full gap-3">
          <PageHeading
            title={board.name}
            description={`${board.lists.length} danh sách · ${countCards(board)} thẻ`}
          />

          {board.role && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-300 self-start sm:self-auto">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Vai trò của bạn: {board.role}</span>
            </div>
          )}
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
