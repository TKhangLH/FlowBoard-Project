import { useContext } from 'react'
import type { Board, BoardCardItem, BoardList } from '../types/board.types'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { LabelBadge } from '../labels/LabelBadge'
import { labelsForCard } from '../labels/labelData'
import { DueDateBadge } from '../due-date/DueDateBadge'
import { useDueDate } from '../due-date/useDueDate'
import { isDoneList } from '../due-date/dueDate'
import { AssigneeAvatars } from '../assignees/AssigneeAvatars'
import { CardCover } from '../attachments/CardCover'

interface ListCardItemProps {
  card: BoardCardItem
  list: BoardList
  board: Board
}

export function ListCardItem({ card, list, board }: ListCardItemProps) {
  const { openCard } = useContext(CardDetailsContext)
  const done = isDoneList(list)
  const overdue = useDueDate(card.dueDate, done)
  const labels = labelsForCard(board, card)

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Mở chi tiết thẻ: ${card.title}`}
      data-testid={`list-card-${card.id}`}
      className="list-card-item"
      onClick={() => openCard(card.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          openCard(card.id)
        }
      }}
    >
      <div className="list-card-content flex-1 min-w-0 pr-3">
        <CardCover boardId={board.id} card={card} compact />
        <span
          className="list-card-title block text-sm font-medium"
          title={card.title}
          tabIndex={0}
        >
          {card.title}
        </span>
      </div>

      <div className="list-card-meta flex flex-wrap items-center gap-2 shrink-0">
        {labels.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {labels.map((label) => (
              <LabelBadge key={label.id} label={label} />
            ))}
          </div>
        )}

        {card.dueDate && <DueDateBadge value={card.dueDate} overdue={overdue} isDone={done} />}

        {card.assignees && card.assignees.length > 0 && (
          <div className="!mt-0">
            <AssigneeAvatars members={card.assignees} />
          </div>
        )}
      </div>
    </div>
  )
}
