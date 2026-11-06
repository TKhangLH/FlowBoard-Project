import type { BoardCardItem } from '../types/board.types'
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import { useContext, useRef } from 'react'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { LabelBadge } from '../labels/LabelBadge'
import { labelsForCard } from '../labels/labelData'
import { isCardDragOrigin } from '../dnd/cardActivation'
import { DueDateBadge } from '../due-date/DueDateBadge'
import { DUE_DATE_UNSAVED, isDoneList } from '../due-date/dueDate'
import { useDueDate } from '../due-date/useDueDate'
import { AssigneeAvatars } from '../assignees/AssigneeAvatars'

interface KanbanCardProps {
  card: BoardCardItem
  children?: ReactNode
  containerRef?: Ref<HTMLLIElement>
  containerProps?: HTMLAttributes<HTMLLIElement> & { 'data-card-id'?: string; 'data-dragging'?: boolean }
  isEditing?: boolean
}

export function KanbanCard({ card, children, containerRef, containerProps, isEditing = false }: KanbanCardProps) {
  const { board, openCard } = useContext(CardDetailsContext)
  const pointerCanOpen = useRef(true)
  const done = isDoneList(board?.lists.find(list => list.cards.some(item => item.id === card.id)))
  const overdue = useDueDate(card.dueDate, done)
  return (
    <li
      {...containerProps}
      data-card-overdue={overdue}
      onPointerDownCapture={event => {
        pointerCanOpen.current = isCardDragOrigin(event.target, event.currentTarget)
        containerProps?.onPointerDownCapture?.(event)
      }}
      onClick={event => {
        containerProps?.onClick?.(event)
        if (board && !isEditing && pointerCanOpen.current && !event.defaultPrevented && isCardDragOrigin(event.target, event.currentTarget)) openCard(card.id)
      }}
      ref={containerRef}
      className={`rounded-lg border p-3 text-sm leading-snug shadow-sm [overflow-wrap:anywhere] ${containerProps?.className ?? ''}`}
      style={{
        backgroundColor: 'var(--clr-surface-card)',
        borderColor: 'var(--clr-border)',
        color: 'var(--clr-text)',
        ...containerProps?.style,
        ...(overdue ? { borderColor: '#dc2626' } : {}),
      }}
    >
      {children ?? <span data-card-title>{card.title}</span>}
      {card.dueDate && <div className="mt-2" aria-live="polite"><DueDateBadge value={card.dueDate} overdue={overdue} /></div>}
      {card.dueDateUnsaved && <p className="mt-1 text-xs" style={{ color: 'var(--clr-text-muted)' }}>{DUE_DATE_UNSAVED}</p>}
      <AssigneeAvatars members={card.assignees} />
      {board && <>
        <div className="mt-2 flex flex-wrap gap-1" aria-label="Nhãn trên thẻ">
          {labelsForCard(board, card).map(label => <LabelBadge key={label.id} label={label} />)}
        </div>
        {!isEditing && <button type="button" className="label-button mt-2" aria-label={`Mở chi tiết thẻ ${card.title}`} onClick={() => openCard(card.id)}>Chi tiết</button>}
      </>}
    </li>
  )
}
