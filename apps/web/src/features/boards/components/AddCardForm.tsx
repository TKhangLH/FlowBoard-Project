import { useState, useRef, useEffect } from 'react'
import { Plus, X, AlertCircle, Loader2 } from 'lucide-react'
import { useBoardStore } from '../stores/useBoardStore'
import { createCardSchema } from '../schemas/cardSchema'

export interface AddCardFormProps {
  boardId: string
  listId: string
}

export function AddCardForm({ boardId, listId }: AddCardFormProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const submittingRef = useRef(false)
  const shouldFocusInputRef = useRef(false)
  const addCard = useBoardStore((state) => state.addCard)

  const errorId = `add-card-error-${listId}`
  const inputId = `add-card-input-${listId}`

  useEffect(() => {
    if (isOpen && !isSubmitting && shouldFocusInputRef.current) {
      shouldFocusInputRef.current = false
      inputRef.current?.focus()
    }
  }, [isOpen, isSubmitting])

  const handleOpen = () => {
    shouldFocusInputRef.current = true
    setIsOpen(true)
    setTitle('')
    setError(null)
  }

  const handleClose = () => {
    if (submittingRef.current || isSubmitting) return
    shouldFocusInputRef.current = false
    setIsOpen(false)
    setTitle('')
    setError(null)
  }

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (submittingRef.current || isSubmitting) return

    const validation = createCardSchema.safeParse({ boardId, listId, title })
    if (!validation.success) {
      setError(validation.error.issues[0]?.message || 'Tiêu đề thẻ không hợp lệ')
      inputRef.current?.focus()
      return
    }

    submittingRef.current = true
    setIsSubmitting(true)
    setError(null)

    try {
      const result = await addCard(boardId, listId, title)
      if (result.success) {
        setTitle('')
        setError(null)
        shouldFocusInputRef.current = true
      } else {
        setError(result.error || 'Không thể tạo thẻ')
        shouldFocusInputRef.current = true
      }
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      void handleSubmit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      handleClose()
    }
  }

  if (!isOpen) {
    return (
      <div className="mt-2.5 pt-1">
        <button
          type="button"
          onClick={handleOpen}
          className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          style={{
            color: 'var(--clr-text-muted)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--clr-surface-hover)'
            e.currentTarget.style.color = 'var(--clr-text)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = 'var(--clr-text-muted)'
          }}
        >
          <Plus className="h-3.5 w-3.5 shrink-0 text-indigo-400" aria-hidden="true" />
          <span>Thêm thẻ</span>
        </button>
      </div>
    )
  }

  return (
    <div className="mt-2.5 pt-1">
      <form onSubmit={handleSubmit} className="space-y-2" noValidate>
        <div>
          <label htmlFor={inputId} className="sr-only">
            Tiêu đề thẻ công việc
          </label>
          <input
            id={inputId}
            ref={inputRef}
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (error) setError(null)
            }}
            onKeyDown={handleKeyDown}
            placeholder="Nhập tiêu đề thẻ..."
            disabled={isSubmitting}
            className="w-full rounded-lg border px-2.5 py-2 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
            style={{
              backgroundColor: 'var(--clr-surface-input)',
              borderColor: error ? 'rgb(244 63 94)' : 'var(--clr-border-input)',
              color: 'var(--clr-text)',
            }}
            aria-label="Tiêu đề thẻ công việc"
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
          />

          {error && (
            <div
              id={errorId}
              role="alert"
              className="mt-1.5 flex items-start gap-1.5 text-xs text-rose-400"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Đang thêm...</span>
              </>
            ) : (
              <span>Thêm thẻ</span>
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            style={{ color: 'var(--clr-text-muted)' }}
            aria-label="Hủy thêm thẻ"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Hủy</span>
          </button>
        </div>
      </form>
    </div>
  )
}
