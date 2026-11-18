import { useEffect, useRef } from 'react'
import { Trash2, X } from 'lucide-react'
import { LIST_ERROR_MESSAGES } from '../constants/board.constants'
import './DeleteListConfirmModal.css'

export interface DeleteListConfirmModalProps {
  isOpen: boolean
  listTitle: string
  cardCount: number
  isDeleting: boolean
  error: string | null
  onConfirm: () => void | Promise<void>
  onClose: () => void
}

export function DeleteListConfirmModal({
  isOpen,
  listTitle,
  cardCount,
  isDeleting,
  error,
  onConfirm,
  onClose,
}: DeleteListConfirmModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const dialog = dialogRef.current
    if (!dialog) return

    const previousFocus = document.activeElement
    dialog.showModal()
    cancelButtonRef.current?.focus()

    return () => {
      dialog.close()
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus()
      }
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-list-title"
      aria-describedby="delete-list-description"
      className="delete-list-dialog"
      onCancel={(event) => {
        event.preventDefault()
        if (!isDeleting) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDeleting) onClose()
      }}
    >
      <div className="delete-list-dialog__content">
        <header className="delete-list-dialog__header">
          <img
            src="/error-icon.png"
            alt=""
            className="delete-list-dialog__icon"
            aria-hidden="true"
          />
          <h2 id="delete-list-title" className="delete-list-dialog__title">
            Xác nhận xóa danh sách
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="delete-list-dialog__close"
            aria-label="Đóng"
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <p className="delete-list-dialog__description">
          Nếu máy chủ từ chối yêu cầu, danh sách và các thẻ bên trong sẽ được giữ nguyên.
        </p>
        <p className="delete-list-dialog__target">
          Danh sách: <strong>{listTitle}</strong> ({cardCount} thẻ)
        </p>
        <p id="delete-list-description" className="delete-list-dialog__warning">
          {LIST_ERROR_MESSAGES.DELETE_CONFIRMATION}
        </p>
        {error && <p role="alert" className="delete-list-dialog__warning">{error}</p>}

        <footer className="delete-list-dialog__actions">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="delete-list-dialog__button delete-list-dialog__button--cancel"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="delete-list-dialog__button delete-list-dialog__button--danger"
          >
            <Trash2 aria-hidden="true" />
            {isDeleting ? 'Đang xóa…' : 'Xác nhận xóa'}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
