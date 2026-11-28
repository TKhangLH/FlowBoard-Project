import { useId, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Modal } from '../../../shared/components/Modal'
import type { Board } from '../types/board.types'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useArchiveState, useArchiveStore } from './archiveStore'

export function DeleteArchivedCardButton({ board, card, className = '', onDeleted }: {
  board: Board
  card: { id: string; title: string }
  className?: string
  onDeleted?: () => void
}) {
  const state = useArchiveState(board.id)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const cancelButton = useRef<HTMLButtonElement>(null)
  const messageId = useId()
  const eligible = state.data?.cards.some(item => item.id === card.id && item.isArchived)
  if (!eligible || !canBoard(normalizeBoardRole(board.role), 'card:delete')) return null
  const disabled = state.pending || state.loading || state.needsRefresh
  const close = () => { if (!state.pending) setOpen(false) }

  async function confirm() {
    setError('')
    try {
      await useArchiveStore.getState().deleteCard(board.id, card.id)
      setOpen(false)
      onDeleted?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xóa thẻ. Vui lòng thử lại sau.')
    }
  }

  return <>
    <button type="button" className={`label-button inline-flex items-center gap-2 text-rose-400 ${className}`}
      aria-label={`Xóa vĩnh viễn thẻ ${card.title}`} aria-haspopup="dialog" disabled={disabled}
      onClick={() => { setError(''); setOpen(true) }}>
      <Trash2 className="h-4 w-4" aria-hidden="true" /> Xóa vĩnh viễn
    </button>
    {open && <Modal title="Xóa vĩnh viễn thẻ" onClose={close} initialFocusRef={cancelButton}>
      <p id={messageId} className="text-sm">Thẻ “{card.title}” sẽ bị xóa vĩnh viễn và không thể khôi phục.</p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-400">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button ref={cancelButton} type="button" className="label-button" disabled={state.pending} onClick={close}>Hủy</button>
        <button type="button" className="rounded-md bg-red-700 px-3 py-2 text-sm text-white disabled:opacity-50"
          aria-describedby={messageId} disabled={disabled} onClick={() => void confirm()}>
          {state.pending ? 'Đang xóa…' : 'Xác nhận xóa'}
        </button>
      </div>
    </Modal>}
  </>
}
