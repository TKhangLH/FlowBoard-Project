import type { BoardCardItem } from '../types/board.types'
import type { HTMLAttributes, ReactNode, Ref } from 'react'

interface KanbanCardProps {
  card: BoardCardItem
  children?: ReactNode
  containerRef?: Ref<HTMLLIElement>
  containerProps?: HTMLAttributes<HTMLLIElement> & { 'data-card-id'?: string; 'data-dragging'?: boolean }
}

export function KanbanCard({ card, children, containerRef, containerProps }: KanbanCardProps) {
  return (
    <li
      {...containerProps}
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
    </li>
  )
}
