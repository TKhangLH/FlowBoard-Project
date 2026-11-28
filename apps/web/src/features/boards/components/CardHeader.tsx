import { Archive, ArrowRightLeft, MoreHorizontal, RotateCcw, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Board, BoardCardItem } from '../types/board.types'
import { CardTitleEditor } from '../activity/CardTitleEditor'
import { Popover } from './Popover'
import { useArchiveStore, useArchiveState } from '../archive/archiveStore'
import { useBoardStore } from '../stores/useBoardStore'
import { boardMoveController } from '../dnd/storePort'
import { intentAt } from '../dnd/model'
import { canBoard, normalizeBoardRole } from '../../board-permissions'

export function CardHeader({ board, card, listTitle, archived, onClose, onSaved, closeButtonRef }: {
  board: Board
  card: BoardCardItem
  listTitle: string
  archived: boolean
  onClose: () => void
  onSaved: () => void
  closeButtonRef: { current: HTMLButtonElement | null }
}) {
  const menuRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [targetListId, setTargetListId] = useState('')
  const [moving, setMoving] = useState(false)
  const archive = useArchiveState(board.id)
  const source = board.lists.find(list => list.cards.some(item => item.id === card.id))
  const canUpdate = canBoard(normalizeBoardRole(board.role), 'card:update')
  const openMove = () => {
    if (!canUpdate || archived) return
    setTargetListId(board.lists.find(list => list.id !== source?.id)?.id ?? source?.id ?? '')
    setMoveOpen(true)
  }
  const moveCard = async () => {
    const current = useBoardStore.getState().getBoardById(board.id)
    if (!current || !canBoard(normalizeBoardRole(current.role), 'card:update')) return
    setMoving(true)
    const cards = current.lists.find(list => list.id === targetListId)?.cards.filter(item => item.id !== card.id) ?? []
    const intent = intentAt(current, card.id, targetListId, cards.length)
    if (intent) await boardMoveController.open(board.id).then(() => boardMoveController.move(intent))
    setMoving(false)
    setMoveOpen(false)
    setMenuOpen(false)
  }
  return <header className="card-detail-header mb-5">
    {archived && <p role="status" className="mb-4 rounded-lg bg-[var(--clr-surface-badge)] px-3 py-2 text-sm text-[var(--clr-text-muted)]">
      Thẻ này đã được lưu trữ
    </p>}
    <div className="flex items-start gap-3">
      <CardTitleEditor board={board} card={card} onSaved={onSaved} />
      {canUpdate && <div className="relative flex shrink-0 gap-1">
        <button ref={menuRef} type="button" aria-label="Thêm thao tác cho thẻ" aria-expanded={menuOpen}
          className="rounded-lg p-2 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)]"
          onClick={() => { setMenuOpen(value => !value); setMoveOpen(false) }}>
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </button>
        {menuOpen && <Popover title="Thao tác thẻ" anchorRef={menuRef} align="end" onClose={() => setMenuOpen(false)}>
          <div className="space-y-2">
            {!moveOpen ? <>
              <button type="button" className="label-button flex w-full items-center gap-2" disabled={archived} onClick={openMove}>
                <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />Di chuyển
              </button>
              <button type="button" className="label-button flex w-full items-center gap-2" disabled={archive.pending}
                onClick={() => { void useArchiveStore.getState().mutate(board.id, 'card', card.id, !archived); setMenuOpen(false) }}>
                {archived ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                {archived ? 'Gửi về bảng' : 'Lưu trữ'}
              </button>
            </> : <div className="space-y-3">
              <label className="block text-xs">Danh sách đích
                <select aria-label="Danh sách đích" className="label-input" value={targetListId} onChange={event => setTargetListId(event.target.value)}>
                  {board.lists.map(list => <option key={list.id} value={list.id}>{list.title}</option>)}
                </select>
              </label>
              <button type="button" className="label-button w-full" disabled={moving || !targetListId} onClick={() => void moveCard()}>
                {moving ? 'Đang di chuyển...' : 'Di chuyển thẻ'}
              </button>
            </div>}
          </div>
        </Popover>}
      </div>}
      <button ref={closeButtonRef} type="button" className="shrink-0 rounded-lg p-2 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--clr-accent-soft-border)]"
        onClick={onClose} aria-label="Đóng cửa sổ">
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
    <p className="mt-1 px-1 text-xs text-[var(--clr-text-muted)]">trong danh sách {listTitle}</p>
  </header>
}
