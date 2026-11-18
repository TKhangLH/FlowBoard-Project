import { X } from 'lucide-react'
import type { Board, BoardCardItem } from '../types/board.types'
import { CardTitleEditor } from '../activity/CardTitleEditor'

export function CardHeader({ board, card, listTitle, archived, onClose, onSaved, closeButtonRef }: {
  board: Board
  card: BoardCardItem
  listTitle: string
  archived: boolean
  onClose: () => void
  onSaved: () => void
  closeButtonRef: { current: HTMLButtonElement | null }
}) {
  return <header className="mb-5">
    {archived && <p role="status" className="mb-4 rounded-lg bg-[var(--clr-surface-badge)] px-3 py-2 text-sm text-[var(--clr-text-muted)]">
      Thẻ này đã được lưu trữ
    </p>}
    <div className="flex items-start gap-3">
      <CardTitleEditor board={board} card={card} onSaved={onSaved} />
      <button ref={closeButtonRef} type="button" className="shrink-0 rounded-lg p-2 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--clr-accent-soft-border)]"
        onClick={onClose} aria-label="Đóng cửa sổ">
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
    <p className="mt-1 px-1 text-xs text-[var(--clr-text-muted)]">trong danh sách {listTitle}</p>
  </header>
}
