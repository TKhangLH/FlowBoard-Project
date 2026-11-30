import { Archive, ArrowRightLeft, Copy, MoreHorizontal, RotateCcw, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Board, BoardCardItem } from '../types/board.types'
import { CardTitleEditor } from '../activity/CardTitleEditor'
import { Popover } from './Popover'
import { useArchiveStore, useArchiveState } from '../archive/archiveStore'
import { useBoardStore } from '../stores/useBoardStore'
import { boardMoveController } from '../dnd/storePort'
import { intentAt } from '../dnd/model'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { DeleteArchivedCardButton } from '../archive/DeleteArchivedCardButton'
import '../board-controls.css'

export function CardHeader({ board, card, listTitle, archived, onClose, onSaved, onCopy, onError, closeButtonRef }: {
  board: Board
  card: BoardCardItem
  listTitle: string
  archived: boolean
  onClose: () => void
  onSaved: () => void
  onCopy?: () => void
  onError: (message: string) => void
  closeButtonRef: { current: HTMLButtonElement | null }
}) {
  const menuRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [targetListId, setTargetListId] = useState('')
  const [moving, setMoving] = useState(false)
  const [position, setPosition] = useState<'start' | 'end'>('end')
  const archive = useArchiveState(board.id)
  const canUpdate = canBoard(normalizeBoardRole(board.role), 'card:update')
  const destinations = board.lists.filter(list => !list.isArchived)
  const source = board.lists.find(list => list.cards.some(item => item.id === card.id))
  const openMove = () => {
    if (!canUpdate || archived) return
    setTargetListId(destinations.find(list => list.id !== source?.id)?.id ?? source?.id ?? '')
    setPosition('end')
    setMoveOpen(true)
  }
  const moveCard = async () => {
    const current = useBoardStore.getState().getBoardById(board.id)
    if (!canUpdate || archived || !current || !canBoard(normalizeBoardRole(current.role), 'card:update')) return
    setMoving(true)
    const cards = current.lists.find(list => list.id === targetListId)?.cards.filter(item => item.id !== card.id) ?? []
    const intent = intentAt(current, card.id, targetListId, position === 'start' ? 0 : cards.length)
    try {
      if (!intent) throw new Error('Không thể xác định vị trí di chuyển của thẻ.')
      await boardMoveController.open(board.id)
      if (!await boardMoveController.move(intent)) throw new Error(boardMoveController.getState(board.id).message || 'Không thể di chuyển thẻ.')
      setMoveOpen(false)
      setMenuOpen(false)
      onSaved()
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Không thể di chuyển thẻ.')
    } finally { setMoving(false) }
  }
  return <header className="card-detail-header mb-5">
    {archived && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--clr-surface-badge)] px-3 py-2 text-sm">
      <p role="status">Thẻ này đã được lưu trữ</p>
      <DeleteArchivedCardButton board={board} card={card} onDeleted={onClose} />
    </div>}
    <div className="flex items-start gap-3">
      <CardTitleEditor board={board} card={card} onSaved={onSaved} />
      <div className="relative flex shrink-0 gap-1">
        {(canUpdate || onCopy) && <button ref={menuRef} type="button" aria-label="Thêm thao tác cho thẻ" aria-expanded={menuOpen}
          className="board-tool-button !px-2"
          onClick={() => { setMenuOpen(value => !value); setMoveOpen(false) }}>
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </button>}
        {menuOpen && (canUpdate || onCopy) && <Popover title={moveOpen ? 'Di chuyển thẻ' : 'Thao tác thẻ'} anchorRef={menuRef} align="end" onClose={() => setMenuOpen(false)}>
          <div className="space-y-2">
            {!moveOpen ? <>
              {canUpdate && !archived && <button type="button" aria-label="Di chuyển thẻ" className="board-tool-button w-full !justify-start" onClick={openMove}>
                <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />Di chuyển
              </button>}
              {onCopy && <button type="button" className="board-tool-button w-full !justify-start" onClick={() => {
                setMenuOpen(false)
                menuRef.current?.focus()
                onCopy()
              }}><Copy className="h-4 w-4" aria-hidden="true" />Sao chép</button>}
              {canUpdate && <button type="button" aria-label={archived ? 'Gửi về bảng thẻ' : 'Lưu trữ thẻ'} className="board-tool-button w-full !justify-start" disabled={archive.pending || archive.loading || archive.needsRefresh}
                onClick={() => void useArchiveStore.getState().mutate(board.id, 'card', card.id, !archived)}>
                {archived ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                {archived ? 'Gửi về bảng' : 'Lưu trữ'}
              </button>}
            </> : <div className="space-y-3">
              <label className="block text-xs">Danh sách đích
                <select aria-label="Danh sách đích" className="label-input" value={targetListId} onChange={event => setTargetListId(event.target.value)}>
                  {destinations.map(list => <option key={list.id} value={list.id}>{list.title}</option>)}
                </select>
              </label>
              <label className="block text-xs">Vị trí
                <select className="label-input" value={position} disabled={moving} onChange={event => setPosition(event.target.value === 'start' ? 'start' : 'end')}>
                  <option value="start">Đầu danh sách</option><option value="end">Cuối danh sách</option>
                </select>
              </label>
              <button type="button" className="board-tool-button board-tool-button--primary w-full" disabled={moving || !targetListId} onClick={() => void moveCard()}>
                {moving ? 'Đang di chuyển...' : 'Di chuyển thẻ'}
              </button>
            </div>}
          </div>
        </Popover>}
      </div>
      <button ref={closeButtonRef} type="button" className="shrink-0 rounded-lg p-2 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--clr-accent-soft-border)]"
        onClick={onClose} aria-label="Đóng cửa sổ">
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
    <p className="mt-1 px-1 text-xs text-[var(--clr-text-muted)]">trong danh sách {listTitle}</p>
    {archive.error && <p role="alert" className="mt-2 text-xs text-rose-400">{archive.error}</p>}
    {!archive.loading && archive.needsRefresh && <button type="button" className="board-tool-button mt-2" onClick={() => void useArchiveStore.getState().refresh(board.id)}>Thử lại bước đọc dữ liệu</button>}
  </header>
}
