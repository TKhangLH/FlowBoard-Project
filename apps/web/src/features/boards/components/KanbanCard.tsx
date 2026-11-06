import { useEffect, useRef, useState } from 'react'
import type { HTMLAttributes, KeyboardEvent, ReactNode, Ref } from 'react'
import { Pencil } from 'lucide-react'
import type { BoardCardItem } from '../types/board.types'
import { cardTitleSchema } from '../schemas/cardSchema'
import { CARD_ERROR_MESSAGES, CARD_TITLE_MAX_LENGTH } from '../constants/board.constants'
import { useBoardStore } from '../stores/useBoardStore'
import { AssigneeAvatars } from '../assignees/AssigneeAvatars'
import { CardDetailsModal } from './CardDetailsModal'

interface KanbanCardProps {
  card: BoardCardItem
  boardId?: string
  canUpdate?: boolean
  onEditingChange?: (isEditing: boolean) => void
  children?: ReactNode
  containerRef?: Ref<HTMLLIElement>
  containerProps?: HTMLAttributes<HTMLLIElement> & { 'data-card-id'?: string; 'data-dragging'?: boolean }
}

export function KanbanCard({
  card,
  boardId,
  canUpdate = false,
  onEditingChange,
  children,
  containerRef,
  containerProps,
}: KanbanCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [draftTitle, setDraftTitle] = useState(card.title)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const isSubmittingRef = useRef(false)
  const closedRef = useRef(false)

  const renameCard = useBoardStore((state) => state.renameCard)
  const fallbackBoardId = useBoardStore(
    (state) =>
      state.currentBoardId ??
      state.boards.find((b) => b.lists.some((l) => l.cards.some((c) => c.id === card.id)))?.id ??
      '',
  )
  const targetBoardId = boardId ?? fallbackBoardId
  const board = useBoardStore(state => state.boards.find(item => item.id === targetBoardId))
  const liveCard = board?.lists.flatMap(list => list.cards).find(item => item.id === card.id)

  const isEditingEffective = isEditing && canUpdate

  useEffect(() => {
    if (isEditingEffective) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditingEffective])

  const openEditor = () => {
    if (!canUpdate) return
    closedRef.current = false
    isSubmittingRef.current = false
    setDraftTitle(card.title)
    setErrorMessage(null)
    setIsEditing(true)
    onEditingChange?.(true)
  }

  const cancelEditor = () => {
    closedRef.current = true
    isSubmittingRef.current = false
    setDraftTitle(card.title)
    setErrorMessage(null)
    setIsEditing(false)
    onEditingChange?.(false)
  }

  const submitRename = async () => {
    if (closedRef.current || isSubmittingRef.current) return
    if (!canUpdate) {
      cancelEditor()
      return
    }

    const parsed = cardTitleSchema.safeParse(draftTitle)
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? CARD_ERROR_MESSAGES.EMPTY_TITLE
      setErrorMessage(msg)
      inputRef.current?.focus()
      return
    }

    if (parsed.data === card.title) {
      closedRef.current = true
      setErrorMessage(null)
      setIsEditing(false)
      onEditingChange?.(false)
      return
    }

    isSubmittingRef.current = true
    try {
      const result = await renameCard(targetBoardId, card.id, parsed.data)
      if (result.success) {
        closedRef.current = true
        isSubmittingRef.current = false
        setErrorMessage(null)
        setIsEditing(false)
        onEditingChange?.(false)
      } else {
        isSubmittingRef.current = false
        setErrorMessage(result.error || CARD_ERROR_MESSAGES.RENAME_SYSTEM_ERROR)
        inputRef.current?.focus()
      }
    } catch {
      isSubmittingRef.current = false
      setErrorMessage(CARD_ERROR_MESSAGES.RENAME_SYSTEM_ERROR)
      inputRef.current?.focus()
    }
  }

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      void submitRename()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancelEditor()
    }
  }

  return (
    <li
      {...containerProps}
      ref={containerRef}
      className={`group rounded-lg border p-3 text-sm leading-snug shadow-sm [overflow-wrap:anywhere] ${containerProps?.className ?? ''}`}
      style={{
        backgroundColor: 'var(--clr-surface-card)',
        borderColor: 'var(--clr-border)',
        color: 'var(--clr-text)',
        ...containerProps?.style,
      }}
    >
      {children ?? (
        isEditingEffective ? (
          <div className="flex flex-col gap-1.5" data-no-drag>
            <input
              ref={inputRef}
              type="text"
              value={draftTitle}
              onChange={(e) => {
                setDraftTitle(e.target.value)
                if (errorMessage) setErrorMessage(null)
              }}
              onKeyDown={handleInputKeyDown}
              onBlur={() => {
                void submitRename()
              }}
              maxLength={CARD_TITLE_MAX_LENGTH}
              aria-label={`Đổi tiêu đề thẻ ${card.title}`}
              aria-invalid={errorMessage ? 'true' : 'false'}
              className="w-full rounded border px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
              style={{
                backgroundColor: 'var(--clr-surface-input)',
                borderColor: errorMessage ? 'rgb(244 63 94)' : 'var(--clr-border-input)',
                color: 'var(--clr-text)',
              }}
            />
            {errorMessage && (
              <p role="alert" className="text-xs text-rose-400">
                {errorMessage}
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <span
              data-card-title
              onDoubleClick={canUpdate ? openEditor : undefined}
              className="min-w-0 flex-1"
            >
              {card.title}
            </span>
            {canUpdate && (
              <button
                type="button"
                data-no-drag
                onClick={(e) => {
                  e.stopPropagation()
                  openEditor()
                }}
                aria-label={`Chỉnh sửa tiêu đề thẻ ${card.title}`}
                title="Chỉnh sửa tiêu đề thẻ"
                className="shrink-0 rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 focus-visible:opacity-100 hover:bg-slate-700/50"
                style={{ color: 'var(--clr-text-muted)' }}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )
      )}
      <AssigneeAvatars members={card.assignees} />
      {!isEditingEffective && board && <button type="button" data-no-drag className="mt-3 rounded border border-indigo-400/30 px-2 py-1 text-xs"
        aria-label={`Mở chi tiết thẻ ${card.title}`} onClick={event => { event.stopPropagation(); setDetailsOpen(true) }}>Chi tiết</button>}
      {detailsOpen && board && liveCard && <CardDetailsModal board={board} card={liveCard} onClose={() => setDetailsOpen(false)} />}
    </li>
  )
}
