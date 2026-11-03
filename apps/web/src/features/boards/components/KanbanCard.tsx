import type { BoardCardItem } from '../types/board.types'
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import { useContext, useRef } from 'react'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { LabelBadge } from '../labels/LabelBadge'
import { labelsForCard } from '../labels/labelData'
import { isCardDragOrigin } from '../dnd/cardActivation'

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
  return (
    <li
      {...containerProps}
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
      }}
    >
      {children ?? <span data-card-title>{card.title}</span>}
      {board && <>
        <div className="mt-2 flex flex-wrap gap-1" aria-label="Nhãn trên thẻ">
          {labelsForCard(board, card).map(label => <LabelBadge key={label.id} label={label} />)}
        </div>
        {!isEditing && <button type="button" className="label-button mt-2" aria-label={`Mở chi tiết thẻ ${card.title}`} onClick={() => openCard(card.id)}>Chi tiết</button>}
      </>}
    </li>
  )
}
