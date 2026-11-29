import { useId, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Modal } from '../../../shared/components/Modal'
import type { Board } from '../types/board.types'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useArchiveState, useArchiveStore } from './archiveStore'
import '../board-controls.css'

export function DeleteArchivedCardButton({ board, card, className = '', onDeleted }: {
  board: Board
  card: { id: string; title: string }
  className?: string
  onDeleted?: () => void
}) {
  const state = useArchiveState(board.id)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const locked = useRef(false)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const messageId = useId()
  const eligible = state.data?.cards.some(item => item.id === card.id && item.isArchived)
  if (!eligible || !canBoard(normalizeBoardRole(board.role), 'card:delete')) return null
  const disabled = state.pending || state.loading || state.needsRefresh
  const close = () => { if (!locked.current) setOpen(false) }

  async function confirm() {
    if (locked.current || disabled) return
    locked.current = true
    setDeleting(true)
    setError('')
    try {
      await useArchiveStore.getState().deleteCard(board.id, card.id)
      setOpen(false)
      onDeleted?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xóa thẻ. Vui lòng thử lại sau.')
    } finally {
      locked.current = false
      setDeleting(false)
    }
  }

  return <>
    <button type="button" className={`board-tool-button !text-rose-500 ${className}`}
      aria-label={`Xóa vĩnh viễn thẻ ${card.title}`} aria-haspopup="dialog" disabled={disabled}
      onClick={() => { setError(''); setOpen(true) }}>
      <Trash2 className="h-4 w-4" aria-hidden="true" /> Xóa vĩnh viễn
    </button>
    {open && <Modal title="Xóa vĩnh viễn thẻ" onClose={close} closeDisabled={deleting} initialFocusRef={cancelButton}>
      <p id={messageId} className="text-sm">Thẻ “{card.title}” sẽ bị xóa vĩnh viễn và không thể khôi phục.</p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-400">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button ref={cancelButton} type="button" className="board-tool-button" disabled={deleting} onClick={close}>Hủy</button>
        <button type="button" className="board-tool-button board-tool-button--danger"
          aria-describedby={messageId} aria-busy={deleting} disabled={disabled || deleting} onClick={() => void confirm()}>
          {deleting ? 'Đang xóa…' : 'Xác nhận xóa'}
        </button>
      </div>
    </Modal>}
  </>
}
