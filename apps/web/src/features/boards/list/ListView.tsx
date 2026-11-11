import { useState } from 'react'
import { useBoardStore } from '../stores/useBoardStore'
import { ListGroupSection } from './ListGroupSection'
import './list.css'

export function ListView({ boardId }: { boardId: string }) {
  const board = useBoardStore((state) => state.boards.find((b) => b.id === boardId))

  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({})

  if (!board) {
    return <div className="p-4 text-sm text-[var(--clr-text-muted)]">Không tìm thấy Board.</div>
  }

  const totalCards = board.lists.reduce((sum, list) => sum + list.cards.length, 0)

  const handleToggleCollapse = (listId: string) => {
    setCollapsedMap((prev) => ({
      ...prev,
      [listId]: !prev[listId],
    }))
  }

  const handleExpandAll = () => {
    setCollapsedMap({})
  }

  const handleCollapseAll = () => {
    const allCollapsed: Record<string, boolean> = {}
    board.lists.forEach((list) => {
      allCollapsed[list.id] = true
    })
    setCollapsedMap(allCollapsed)
  }

  return (
    <div
      role="region"
      aria-label={`Chế độ xem Danh sách bảng ${board.name}`}
      className="list-view-container"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="text-xs text-[var(--clr-text-muted)]">
          {board.lists.length} danh sách · {totalCards} thẻ
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="label-button text-xs"
            onClick={handleExpandAll}
          >
            Mở rộng tất cả
          </button>
          <button
            type="button"
            className="label-button text-xs"
            onClick={handleCollapseAll}
          >
            Thu gọn tất cả
          </button>
        </div>
      </div>

      {totalCards === 0 && (
        <p role="status" className="mb-4 text-sm text-[var(--clr-text-muted)]">
          Không có thẻ nào để hiển thị
        </p>
      )}

      {board.lists.map((list) => (
        <ListGroupSection
          key={list.id}
          list={list}
          board={board}
          isCollapsed={Boolean(collapsedMap[list.id])}
          onToggleCollapse={handleToggleCollapse}
        />
      ))}
    </div>
  )
}
