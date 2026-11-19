import type { Board } from '../types/board.types'
import { BoardCard } from './BoardCard'

interface BoardGridProps {
  boards: Board[]
  onSelect: (boardId: string) => void
  onArchive?: (board: Board) => void
  onDelete?: (board: Board) => void
}

export function BoardGrid({ boards, onSelect, onArchive, onDelete }: BoardGridProps) {
  if (boards.length === 0) {
    return (
      <p
        className="rounded-xl border border-dashed px-4 py-12 text-center text-sm"
        style={{
          borderColor: 'var(--clr-border-subtle)',
          color: 'var(--clr-text-muted)',
        }}
      >
        Chưa có bảng nào.
      </p>
    )
  }

  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {boards.map((board) => (
        <li key={board.id} className="min-w-0">
          <BoardCard
            board={board}
            onSelect={onSelect}
            onArchive={onArchive}
            onDelete={onDelete}
          />
        </li>
      ))}
    </ul>
  )
}
