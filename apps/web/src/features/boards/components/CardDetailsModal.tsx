import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Board, BoardCardItem } from '../types/board.types'
import { CardAssignees } from '../assignees/CardAssignees'

export function CardDetailsModal({ board, card, onClose }: { board: Board; card: BoardCardItem; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    const previous = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])
  return createPortal(<dialog ref={dialog} aria-labelledby={titleId} aria-modal="true"
    className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border p-6 shadow-xl backdrop:bg-black/60"
    style={{ backgroundColor: 'var(--clr-surface-card)', color: 'var(--clr-text)', borderColor: 'var(--clr-border)' }}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header className="flex items-start justify-between gap-4">
      <h2 id={titleId} className="break-words text-lg font-semibold">Chi tiết thẻ: {card.title}</h2>
      <button type="button" aria-label="Đóng chi tiết thẻ" onClick={onClose} className="rounded px-2 py-1">×</button>
    </header>
    <CardAssignees key={`${board.id}:${card.id}`} board={board} card={card} />
  </dialog>, document.body)
}
