import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { Board, BoardList } from '../types/board.types'
import { ListCardItem } from './ListCardItem'

interface ListGroupSectionProps {
  list: BoardList
  board: Board
  isCollapsed?: boolean
  onToggleCollapse?: (listId: string) => void
  emptyStatus?: string
}

export function ListGroupSection({
  list,
  board,
  isCollapsed = false,
  onToggleCollapse,
  emptyStatus,
}: ListGroupSectionProps) {
  const [internalCollapsed, setInternalCollapsed] = useState(false)
  const collapsed = onToggleCollapse ? isCollapsed : internalCollapsed

  const handleToggle = () => {
    if (onToggleCollapse) {
      onToggleCollapse(list.id)
    } else {
      setInternalCollapsed((prev) => !prev)
    }
  }

  const cardCount = list.cards.length

  return (
    <section
      aria-label={`Nhóm danh sách ${list.title}`}
      className="list-group-section mb-4"
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        aria-controls={`list-panel-${list.id}`}
        aria-label={`${collapsed ? 'Mở rộng' : 'Thu gọn'} danh sách ${list.title}`}
        className="list-group-header"
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleToggle()
          }
        }}
      >
        <div className="list-group-title">
          {collapsed ? (
            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--clr-text-muted)]" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--clr-text-muted)]" aria-hidden="true" />
          )}
          <span className="font-semibold text-sm">{list.title}</span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--clr-surface-badge)] text-[var(--clr-text-muted)] font-medium">
            {cardCount}
          </span>
        </div>
      </div>

      {!collapsed && (
        <div
          id={`list-panel-${list.id}`}
          role="region"
          aria-label={`Các thẻ của danh sách ${list.title}`}
          className="list-group-body flex flex-col gap-2 mt-2 pl-2"
        >
          {cardCount === 0 ? (
            <div className="p-3 text-xs text-[var(--clr-text-muted)] italic">
              {emptyStatus && <p role="status">{emptyStatus}</p>}
              {(!emptyStatus || emptyStatus === 'Không có thẻ') && <p>Chưa có thẻ nào trong danh sách này</p>}
            </div>
          ) : (
            list.cards.map((card) => (
              <ListCardItem key={card.id} card={card} list={list} board={board} />
            ))
          )}
        </div>
      )}
    </section>
  )
}
