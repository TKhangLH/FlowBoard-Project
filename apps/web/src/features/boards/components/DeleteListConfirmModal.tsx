import { useEffect, useRef } from 'react'
import { Trash2, X } from 'lucide-react'
import { LIST_ERROR_MESSAGES } from '../constants/board.constants'
import './DeleteListConfirmModal.css'

export interface DeleteListConfirmModalProps {
  isOpen: boolean
  listTitle: string
  cardCount: number
  onConfirm: () => void
  onClose: () => void
}

export function DeleteListConfirmModal({
  isOpen,
  listTitle,
  cardCount,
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
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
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
            className="delete-list-dialog__close"
            aria-label="Đóng"
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <p className="delete-list-dialog__description">
          Hành động này sẽ xóa danh sách và toàn bộ thẻ bên trong
        </p>
        <p className="delete-list-dialog__target">
          Danh sách: <strong>{listTitle}</strong> ({cardCount} thẻ)
        </p>
        <p id="delete-list-description" className="delete-list-dialog__warning">
          {LIST_ERROR_MESSAGES.DELETE_CONFIRMATION}
        </p>

        <footer className="delete-list-dialog__actions">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onClose}
            className="delete-list-dialog__button delete-list-dialog__button--cancel"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="delete-list-dialog__button delete-list-dialog__button--danger"
          >
            <Trash2 aria-hidden="true" />
            Xác nhận xóa
          </button>
        </footer>
      </div>
    </dialog>
  )
}
