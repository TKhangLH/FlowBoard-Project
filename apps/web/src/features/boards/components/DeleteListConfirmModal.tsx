import { useEffect, useRef } from 'react'
import { AlertTriangle, Trash2, X } from 'lucide-react'
import { LIST_ERROR_MESSAGES } from '../constants/board.constants'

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
  const confirmButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (isOpen) {
      // Focus nút xác nhận khi modal mở
      confirmButtonRef.current?.focus()

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onClose()
        }
      }
      window.addEventListener('keydown', handleKeyDown)
      return () => window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-list-title"
      aria-describedby="delete-list-description"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl transition-all"
        style={{
          backgroundColor: 'var(--clr-surface-modal)',
          borderColor: 'var(--clr-border)',
        }}
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-500/10 text-rose-400">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="delete-list-title"
                className="text-base font-semibold leading-6 text-[var(--clr-text)]"
              >
                Xác nhận xóa danh sách
              </h2>
              <p className="text-xs text-[var(--clr-text-muted)]">
                Hành động này sẽ xóa danh sách và toàn bộ thẻ bên trong
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] hover:text-[var(--clr-text)] focus:outline-none"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="my-4 rounded-xl border border-rose-500/20 bg-rose-500/5 p-4">
          <p
            id="delete-list-description"
            className="text-sm font-medium text-[var(--clr-text)] leading-relaxed"
          >
            {LIST_ERROR_MESSAGES.DELETE_CONFIRMATION}
          </p>
          <div className="mt-2 text-xs text-[var(--clr-text-secondary)]">
            Danh sách: <strong className="text-[var(--clr-text)] font-semibold">{listTitle}</strong> ({cardCount} thẻ)
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--clr-border-input)] bg-[var(--clr-surface-modal)] px-4 py-2 text-sm font-medium text-[var(--clr-text-secondary)] transition-colors hover:bg-[var(--clr-surface-hover)] hover:text-[var(--clr-text)] focus:outline-none"
          >
            Hủy
          </button>
          <button
            ref={confirmButtonRef}
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2 focus:ring-offset-slate-900"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Xác nhận xóa
          </button>
        </div>
      </div>
    </div>
  )
}

