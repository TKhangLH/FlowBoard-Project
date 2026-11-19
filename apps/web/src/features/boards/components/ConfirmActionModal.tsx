import { useEffect, useId } from 'react'
import { X, AlertCircle, AlertTriangle, RotateCcw, Trash2, Archive, Loader2 } from 'lucide-react'

export type ConfirmActionType = 'archive' | 'restore' | 'delete'

export interface ConfirmActionModalProps {
  isOpen: boolean
  actionType: ConfirmActionType
  boardName: string
  isLoading?: boolean
  errorMessage?: string | null
  onConfirm: () => void | Promise<void>
  onClose: () => void
}

export function ConfirmActionModal({
  isOpen,
  actionType,
  boardName,
  isLoading = false,
  errorMessage = null,
  onConfirm,
  onClose,
}: ConfirmActionModalProps) {
  const titleId = useId()

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isLoading, onClose])

  if (!isOpen) return null

  const config = {
    archive: {
      title: 'Lưu trữ bảng',
      icon: <Archive className="h-5 w-5 text-amber-400" aria-hidden="true" />,
      iconBg: 'bg-amber-500/10 border-amber-500/30',
      message: `Bạn có chắc chắn muốn lưu trữ bảng "${boardName}"? Bảng sẽ chuyển sang mục "Board đã lưu trữ" và tạm thời không thể chỉnh sửa.`,
      confirmText: 'Lưu trữ Board',
      confirmBtnClass: 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/25',
    },
    restore: {
      title: 'Khôi phục bảng',
      icon: <RotateCcw className="h-5 w-5 text-indigo-400" aria-hidden="true" />,
      iconBg: 'bg-indigo-500/10 border-indigo-500/30',
      message: `Bạn có chắc chắn muốn khôi phục bảng "${boardName}"? Bảng sẽ hiển thị lại trong danh sách làm việc chính.`,
      confirmText: 'Khôi phục Board',
      confirmBtnClass: 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/25',
    },
    delete: {
      title: 'Xóa vĩnh viễn bảng',
      icon: <Trash2 className="h-5 w-5 text-red-400" aria-hidden="true" />,
      iconBg: 'bg-red-500/10 border-red-500/30',
      message: `Hành động này không thể hoàn tác! Toàn bộ danh sách, thẻ công việc và bình luận trong bảng "${boardName}" sẽ bị xóa vĩnh viễn khỏi hệ thống.`,
      confirmText: 'Xóa vĩnh viễn Board',
      confirmBtnClass: 'bg-red-600 hover:bg-red-500 text-white shadow-red-600/25',
    },
  }[actionType]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="confirm-action-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) onClose()
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-gray-800 bg-[#121824] p-6 shadow-2xl transition-all duration-200">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-gray-800/80">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl border ${config.iconBg}`}
            >
              {config.icon}
            </div>
            <div>
              <h2 id={titleId} className="text-lg font-semibold text-gray-100">
                {config.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-800 hover:text-gray-200 transition-colors disabled:opacity-50"
            aria-label="Đóng cửa sổ"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="mt-4 space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/40 p-3 text-sm text-red-200 animate-shake"
            >
              <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex items-start gap-3 rounded-xl border border-gray-800 bg-gray-900/50 p-3.5 text-sm text-gray-300">
            {actionType === 'delete' && (
              <AlertTriangle className="h-5 w-5 shrink-0 text-red-400 mt-0.5" aria-hidden="true" />
            )}
            <p className="leading-relaxed">{config.message}</p>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-gray-800/80">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            data-testid="cancel-action-btn"
            className="rounded-xl px-4 py-2.5 text-sm font-medium text-gray-400 hover:bg-gray-800 hover:text-gray-200 transition-colors disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={isLoading}
            data-testid="confirm-action-btn"
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-lg transition-all duration-150 focus-visible:outline-2 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${config.confirmBtnClass}`}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Đang xử lý...</span>
              </>
            ) : (
              <span>{config.confirmText}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
