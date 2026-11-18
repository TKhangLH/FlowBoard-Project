import { useEffect, useRef } from 'react'
import { AlertTriangle, Trash2, X } from 'lucide-react'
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
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        if (document.activeElement?.getAttribute('data-confirm-delete') === 'true') {
          event.preventDefault()
          if (!isDeleting) void onConfirm()
        } else {
          event.preventDefault()
        }
      }}
    >
      <div className="delete-list-dialog__content">
        <header className="delete-list-dialog__header">
          <AlertTriangle className="delete-list-dialog__icon" aria-hidden="true" />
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

        <p id="delete-list-description" className="delete-list-dialog__description">
          Danh sách <strong>{listTitle}</strong> và <strong>{cardCount} thẻ</strong> bên trong sẽ bị xóa.
          Hành động này không thể hoàn tác.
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
            data-confirm-delete="true"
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
