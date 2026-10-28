import { useState, useId } from 'react'
import { X, Layout, AlertCircle, Loader2 } from 'lucide-react'
import { useBoardStore } from '../stores/useBoardStore'
import { createBoardSchema } from '../schemas/boardSchema'
import { BOARD_NAME_MAX_LENGTH } from '../constants/board.constants'
import type { Board } from '../types/board.types'

export interface CreateBoardModalProps {
  isOpen: boolean
  workspaceId: string
  workspaceName?: string
  onClose: () => void
  onCreated?: (board: Board) => void
}

export function CreateBoardModal({
  isOpen,
  workspaceId,
  workspaceName,
  onClose,
  onCreated,
}: CreateBoardModalProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const baseId = useId()
  const nameInputId = `${baseId}-board-name`
  const descInputId = `${baseId}-board-desc`

  const createBoard = useBoardStore((state) => state.createBoard)
  const isLoading = useBoardStore((state) => state.isLoading)
  const storeError = useBoardStore((state) => state.errorMessage)
  const simulateSystemError = useBoardStore((state) => state.simulateSystemError)
  const setSimulateSystemError = useBoardStore((state) => state.setSimulateSystemError)
  const clearError = useBoardStore((state) => state.clearError)

  if (!isOpen) return null

  const handleClose = () => {
    if (isLoading) return
    setName('')
    setDescription('')
    setLocalError(null)
    clearError()
    onClose()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLocalError(null)

    // Validate trước bằng Zod theo kịch bản BDD
    const validation = createBoardSchema.safeParse({
      name,
      workspaceId,
      description,
    })

    if (!validation.success) {
      const issue = validation.error.issues[0]
      setLocalError(issue?.message || 'Thông tin bảng không hợp lệ')
      return
    }

    const result = await createBoard({
      workspaceId,
      name,
      description,
    })

    if (result.success && result.board) {
      setName('')
      setDescription('')
      setLocalError(null)
      onCreated?.(result.board)
      onClose()
    }
  }

  const activeError = localError || storeError

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-create-board-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose()
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-gray-800 bg-[#121824] p-6 shadow-2xl transition-all duration-200">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-gray-800/80">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-400">
              <Layout className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="modal-create-board-title" className="text-lg font-semibold text-gray-100">
                Tạo bảng mới
              </h2>
              {workspaceName && (
                <p className="text-xs text-gray-400 mt-0.5">
                  Không gian làm việc: <span className="text-indigo-300 font-medium">{workspaceName}</span>
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isLoading}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-800 hover:text-gray-200 transition-colors disabled:opacity-50"
            aria-label="Đóng cửa sổ"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Thông báo lỗi */}
          {activeError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/40 p-3 text-sm text-red-200 animate-shake"
            >
              <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          )}

          {/* Tên bảng */}
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label htmlFor={nameInputId} className="block text-xs font-semibold uppercase tracking-wider text-gray-300">
                Tên bảng <span className="text-red-400">*</span>
              </label>
              <span className="text-xs text-gray-500 tabular-nums">
                {name.length}/{BOARD_NAME_MAX_LENGTH}
              </span>
            </div>
            <input
              id={nameInputId}
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (localError || storeError) {
                  setLocalError(null)
                  clearError()
                }
              }}
              placeholder="Ví dụ: FlowBoard MVP"
              disabled={isLoading}
              className="w-full rounded-xl border border-gray-700 bg-gray-900/80 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
            />
          </div>

          {/* Mô tả bảng (tùy chọn) */}
          <div>
            <label htmlFor={descInputId} className="block text-xs font-semibold uppercase tracking-wider text-gray-300 mb-1.5">
              Mô tả bảng <span className="text-gray-500 font-normal lowercase">(không bắt buộc)</span>
            </label>
            <textarea
              id={descInputId}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mục đích hoặc phạm vi của bảng công việc này..."
              disabled={isLoading}
              className="w-full rounded-xl border border-gray-700 bg-gray-900/80 px-4 py-2 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-50 resize-none"
            />
          </div>

          {/* Công cụ hỗ trợ kiểm thử Edge Case 4 (Lỗi hệ thống 500) */}
          <div className="rounded-lg border border-gray-800 bg-gray-900/40 p-2.5 text-xs text-gray-400 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <span>Mô phỏng lỗi hệ thống 500 (Edge Case 4):</span>
            </span>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={simulateSystemError}
                onChange={(e) => setSimulateSystemError(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-8 h-4 bg-gray-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-amber-600"></div>
            </label>
          </div>

          {/* Actions */}
          <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-gray-800/80">
            <button
              type="button"
              onClick={handleClose}
              disabled={isLoading}
              className="rounded-xl border border-gray-700 px-4 py-2.5 text-sm font-medium text-gray-300 hover:bg-gray-800 hover:text-white transition-colors disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 hover:shadow-indigo-500/35 transition-all disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Đang tạo...</span>
                </>
              ) : (
                <span>Tạo Bảng</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
