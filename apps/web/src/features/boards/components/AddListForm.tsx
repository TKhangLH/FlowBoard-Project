import { useState, useRef, useEffect } from 'react'
import { Plus, X, AlertCircle, Loader2 } from 'lucide-react'
import { useBoardStore } from '../stores/useBoardStore'
import { createListSchema } from '../schemas/listSchema'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { BOARD_ERROR_MESSAGES } from '../constants/board.constants'

export interface AddListFormProps {
  boardId: string
}

export function AddListForm({ boardId }: AddListFormProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const addList = useBoardStore((state) => state.addList)

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus()
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const closeOnOutside = (event: MouseEvent) => {
      if (!formRef.current?.contains(event.target as Node) && title.trim() === '') {
        setIsOpen(false)
        setTitle('')
        setError(null)
      }
    }
    document.addEventListener('mousedown', closeOnOutside)
    return () => document.removeEventListener('mousedown', closeOnOutside)
  }, [isOpen, title])

  const handleOpen = () => {
    setIsOpen(true)
    setTitle('')
    setError(null)
  }

  const handleClose = () => {
    setIsOpen(false)
    setTitle('')
    setError(null)
  }

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (isSubmitting) return

    const board = useBoardStore.getState().getBoardById(boardId)
    if (board && !canBoard(normalizeBoardRole(board.role), 'list:create')) {
      setError(BOARD_ERROR_MESSAGES.FORBIDDEN)
      return
    }

    // 1. Client-side Zod validation
    const validation = createListSchema.safeParse({ boardId, title })
    if (!validation.success) {
      setError(validation.error.issues[0]?.message || 'Tên danh sách không hợp lệ')
      return
    }

    setIsSubmitting(true)
    setError(null)

    const result = await addList(boardId, title)
    setIsSubmitting(false)

    if (result.success) {
      setTitle('')
      setError(null)
      // Giữ form mở và focus lại input để người dùng có thể thêm tiếp cột thứ 2 theo kịch bản BDD
      inputRef.current?.focus()
    } else {
      setError(result.error || 'Không thể tạo danh sách')
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSubmit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      handleClose()
    }
  }

  if (!isOpen) {
    return (
      <div className="min-w-0 w-[272px] shrink-0">
        <button
          type="button"
          onClick={handleOpen}
          className="flex w-full items-center gap-2 rounded-xl border border-dashed px-4 py-3 text-sm font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          style={{
            borderColor: 'var(--clr-border)',
            backgroundColor: 'var(--clr-surface-column)',
            color: 'var(--clr-text-muted)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = 'var(--clr-border-input-hover)'
            e.currentTarget.style.color = 'var(--clr-text)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'var(--clr-border)'
            e.currentTarget.style.color = 'var(--clr-text-muted)'
          }}
        >
          <Plus className="h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" />
          <span>Thêm danh sách khác</span>
        </button>
      </div>
    )
  }

  return (
    <div
      ref={formRef}
      className="min-w-0 w-[272px] shrink-0 rounded-xl border p-3 shadow-md"
      style={{
        backgroundColor: 'var(--clr-surface-column)',
        borderColor: 'var(--clr-border)',
      }}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <input
            ref={inputRef}
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (error) setError(null)
            }}
            onKeyDown={handleKeyDown}
            placeholder="Nhập tên danh sách..."
            maxLength={60}
            disabled={isSubmitting}
            className="w-full rounded-lg border px-3 py-2 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
            style={{
              backgroundColor: 'var(--clr-surface-input)',
              borderColor: error ? 'rgb(244 63 94)' : 'var(--clr-border-input)',
              color: 'var(--clr-text)',
            }}
            aria-invalid={!!error}
            aria-describedby={error ? 'add-list-error' : undefined}
          />

          {error && (
            <div
              id="add-list-error"
              role="alert"
              className="mt-1.5 flex items-start gap-1.5 text-xs text-rose-400"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Đang thêm...</span>
              </>
            ) : (
              <span>Thêm danh sách</span>
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="rounded-lg p-1.5 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] hover:text-[var(--clr-text)] focus:outline-none"
            aria-label="Hủy thêm danh sách"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  )
}

