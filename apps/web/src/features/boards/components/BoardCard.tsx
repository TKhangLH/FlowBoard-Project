import { ArrowRight, Shield, Archive, Trash2 } from 'lucide-react'
import type { Board } from '../types/board.types'
import { formatRoleLabel } from '../../../shared'
import { countCards } from '../utils/boardStats'

interface BoardCardProps {
  board: Board
  onSelect: (boardId: string) => void
  onArchive?: (board: Board) => void
  onDelete?: (board: Board) => void
}

export function BoardCard({ board, onSelect, onArchive, onDelete }: BoardCardProps) {
  const isAdmin = board.role === 'Admin'

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(board.id)
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(board.id)}
      onKeyDown={handleKeyDown}
      className="group flex h-full min-h-32 w-full min-w-0 flex-col items-start gap-3 rounded-xl border p-4 text-left backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-500/50 hover:shadow-lg hover:shadow-indigo-500/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 cursor-pointer"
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
      <div className="flex w-full items-center justify-between">
        <span className="h-1 w-8 rounded-full bg-indigo-500" aria-hidden="true" />
        <div className="flex items-center gap-1.5">
          {board.role && (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
              <Shield className="h-2.5 w-2.5" aria-hidden="true" />
              <span>{formatRoleLabel(board.role)}</span>
            </span>
          )}
          {isAdmin && onArchive && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onArchive(board)
              }}
              title="Lưu trữ Board"
              aria-label={`Lưu trữ Board ${board.name}`}
              className="inline-flex items-center justify-center rounded-lg p-1 text-gray-400 hover:bg-amber-500/10 hover:text-amber-400 transition-colors"
            >
              <Archive className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {isAdmin && onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onDelete(board)
              }}
              title="Xóa vĩnh viễn Board"
              aria-label={`Xóa vĩnh viễn Board ${board.name}`}
              className="inline-flex items-center justify-center rounded-lg p-1 text-gray-400 hover:bg-red-500/10 hover:text-red-400 transition-colors"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <span
        className="max-w-full text-base font-semibold leading-snug [overflow-wrap:anywhere] line-clamp-2"
        style={{ color: 'var(--clr-text)' }}
      >
        {board.name}
      </span>

      {board.description && (
        <span className="text-xs text-gray-400 line-clamp-2" style={{ color: 'var(--clr-text-muted)' }}>
          {board.description}
        </span>
      )}

      <span
        className="mt-auto flex w-full items-center justify-between gap-3 border-t pt-3 text-xs"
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
    </div>
  )
}
