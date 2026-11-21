import { useState } from 'react'
import { Archive, ChevronDown, ChevronRight, RotateCcw, Trash2, Shield, AlertCircle } from 'lucide-react'
import type { ArchivedBoard } from '../types/board.types'

export interface ArchivedBoardsListProps {
  archivedBoards: ArchivedBoard[]
  isLoading?: boolean
  errorMessage?: string | null
  onRestore: (board: ArchivedBoard) => void
  onDelete: (board: ArchivedBoard) => void
}

export function ArchivedBoardsList({
  archivedBoards,
  isLoading = false,
  errorMessage = null,
  onRestore,
  onDelete,
}: ArchivedBoardsListProps) {
  const [isExpanded, setIsExpanded] = useState(true)

  return (
    <section
      className="mt-10 rounded-2xl border border-gray-800 bg-[var(--clr-surface-page)] p-5"
      style={{ borderColor: 'var(--clr-border)' }}
    >
      {/* Header / Toggle */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex items-center gap-2.5 text-left text-sm font-semibold uppercase tracking-wider text-[var(--clr-text-secondary)] hover:text-[var(--clr-text)] transition-colors"
          aria-expanded={isExpanded}
        >
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-gray-400" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden="true" />
          )}
          <Archive className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <span>Board đã lưu trữ ({archivedBoards.length})</span>
        </button>
      </div>

      {isExpanded && (
        <div className="mt-4">
          {errorMessage && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {isLoading ? (
            <div className="py-6 text-center text-sm text-gray-400">
              Đang tải danh sách Board đã lưu trữ...
            </div>
          ) : archivedBoards.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--clr-border-subtle)] px-4 py-8 text-center text-sm text-[var(--clr-text-muted)]">
              Chưa có Board nào được lưu trữ.
            </div>
          ) : (
            <ul className="space-y-3" data-testid="archived-boards-list">
              {archivedBoards.map((board) => {
                const isAdmin = board.role === 'Admin'

                return (
                  <li
                    key={board.id}
                    className="flex flex-col gap-3 rounded-xl border border-[var(--clr-border)] bg-[var(--clr-surface-card)] p-4 sm:flex-row sm:items-center sm:justify-between transition-colors hover:border-[var(--clr-border-input-hover)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--clr-text)] truncate">
                          {board.name}
                        </span>
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                          Đã lưu trữ
                        </span>
                        {board.role && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                            <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>{board.role}</span>
                          </span>
                        )}
                      </div>
                      {board.description && (
                        <p className="mt-1 text-xs text-[var(--clr-text-muted)] line-clamp-1">
                          {board.description}
                        </p>
                      )}
                    </div>

                    {/* RBAC Protected Actions */}
                    {isAdmin && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRestore(board)}
                          aria-label={`Khôi phục Board ${board.name}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-300 transition-colors hover:bg-indigo-500/20 hover:text-indigo-200"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Khôi phục</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(board)}
                          aria-label={`Xóa vĩnh viễn Board ${board.name}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 hover:text-red-200"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Xóa vĩnh viễn</span>
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
