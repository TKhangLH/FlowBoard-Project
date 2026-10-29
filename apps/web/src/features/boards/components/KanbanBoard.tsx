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
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
          style={{
            color: 'var(--clr-text-muted)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--clr-surface-hover)'
            e.currentTarget.style.color = 'var(--clr-text)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = 'var(--clr-text-muted)'
          }}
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
        <p
          className="rounded-xl border border-dashed px-4 py-12 text-center text-sm"
          style={{
            borderColor: 'var(--clr-border-subtle)',
            color: 'var(--clr-text-muted)',
          }}
        >
          Bảng này chưa có danh sách nào.
        </p>
      ) : (
        <div
          role="region"
          aria-label={`Các danh sách của bảng ${board.name}`}
          className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-6 pb-6"
        >
          {board.lists.map((list, index) => (
            <KanbanColumn key={list.id} list={list} index={index} />
          ))}
        </div>
      )}
    </div>
  )
}
