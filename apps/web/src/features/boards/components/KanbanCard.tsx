import { memo, useContext, useEffect, useRef, useState } from 'react'
import type { HTMLAttributes, KeyboardEvent, ReactNode, Ref } from 'react'
import { Ellipsis, FileText, Pencil } from 'lucide-react'
import type { Board, BoardCardItem } from '../types/board.types'
import { cardTitleSchema } from '../schemas/cardSchema'
import { CARD_ERROR_MESSAGES, CARD_TITLE_MAX_LENGTH } from '../constants/board.constants'
import { useBoardStore } from '../stores/useBoardStore'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { LabelBadge } from '../labels/LabelBadge'
import { labelsForCard } from '../labels/labelData'
import { isCardDragOrigin } from '../dnd/cardActivation'
import { DueDateBadge } from '../due-date/DueDateBadge'
import { DUE_DATE_UNSAVED, isDoneList } from '../due-date/dueDate'
import { useDueDate } from '../due-date/useDueDate'
import { AssigneeAvatars } from '../assignees/AssigneeAvatars'
import { CardCover } from '../attachments/CardCover'
import { ArchiveButton } from '../archive/ArchiveControls'
import { Popover } from './Popover'

interface KanbanCardProps {
  card: BoardCardItem
  boardId?: string
  canUpdate?: boolean
  done?: boolean
  onEditingChange?: (isEditing: boolean) => void
  children?: ReactNode
  containerRef?: Ref<HTMLLIElement>
  containerProps?: HTMLAttributes<HTMLLIElement> & { 'data-card-id'?: string; 'data-dragging'?: boolean }
  isEditing?: boolean
}

export const KanbanCard = memo(function KanbanCard(props: KanbanCardProps) {
  const { board, openCard } = useContext(CardDetailsContext)
  const done = props.done ?? isDoneList(board?.lists.find(list => list.cards.some(item => item.id === props.card.id)))
  return <KanbanCardContent {...props} done={done} boardLabels={board?.labels} openCard={board ? openCard : undefined} />
})

const KanbanCardContent = memo(function KanbanCardContent({
  card,
  boardId,
  canUpdate = false,
  done = false,
  boardLabels,
  openCard,
  onEditingChange,
  children,
  containerRef,
  containerProps,
  isEditing: externalEditing = false,
}: KanbanCardProps & { boardLabels?: Board['labels']; openCard?: (id: string) => void }) {
  const [isEditing, setIsEditing] = useState(false)
  const [pending, setPending] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const actionsButton = useRef<HTMLButtonElement>(null)
  const detailsTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelDetails = () => {
    if (detailsTimer.current !== null) clearTimeout(detailsTimer.current)
    detailsTimer.current = null
  }
  const active = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false; cancelDetails() } }, [])
  const [draftTitle, setDraftTitle] = useState(card.title)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const isSubmittingRef = useRef(false)
  const closedRef = useRef(false)

  const renameCard = useBoardStore((state) => state.renameCard)
  const fallbackBoardId = useBoardStore(
    (state) =>
      boardId ?? state.currentBoardId ??
      state.boards.find((b) => b.lists.some((l) => l.cards.some((c) => c.id === card.id)))?.id ??
      '',
  )
  const targetBoardId = fallbackBoardId

  const isEditingEffective = isEditing && canUpdate

  useEffect(() => {
    if (isEditingEffective) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditingEffective])

  const openEditor = () => {
    if (!canUpdate || isSubmittingRef.current) return
    cancelDetails()
    closedRef.current = false
    isSubmittingRef.current = false
    setDraftTitle(card.title)
    setErrorMessage(null)
    setIsEditing(true)
    onEditingChange?.(true)
  }

  const cancelEditor = () => {
    if (isSubmittingRef.current) return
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
    setPending(true)
    try {
      const result = await renameCard(targetBoardId, card.id, parsed.data)
      if (!active.current) return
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
      if (!active.current) return
      isSubmittingRef.current = false
      setErrorMessage(CARD_ERROR_MESSAGES.RENAME_SYSTEM_ERROR)
      inputRef.current?.focus()
    } finally {
      isSubmittingRef.current = false
      if (active.current) setPending(false)
    }
  }

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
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

  const pointerCanOpen = useRef(true)
  const labels = labelsForCard({ labels: boardLabels }, card)
  const overdue = useDueDate(card.dueDate, done)
  return (
    <li
      {...containerProps}
      data-card-overdue={overdue}
      onPointerDownCapture={event => {
        cancelDetails()
        pointerCanOpen.current = isCardDragOrigin(event.target, event.currentTarget)
        containerProps?.onPointerDownCapture?.(event)
      }}
      onClick={event => {
        containerProps?.onClick?.(event)
        if (openCard && !isEditingEffective && !externalEditing && pointerCanOpen.current && !event.defaultPrevented && isCardDragOrigin(event.target, event.currentTarget)) {
          if (event.target instanceof Element && event.target.closest('[data-card-title]') && canUpdate) {
            cancelDetails()
            detailsTimer.current = setTimeout(() => { detailsTimer.current = null; openCard(card.id) }, 350)
          } else openCard(card.id)
        }
      }}
      ref={containerRef}
      className={`group rounded-lg border p-2 text-sm leading-snug shadow-sm hover:border-slate-500/50 hover:shadow-md cursor-pointer [overflow-wrap:anywhere] ${containerProps?.className ?? ''}`}
      style={{
        backgroundColor: 'var(--clr-surface-card)',
        borderColor: 'var(--clr-border)',
        color: 'var(--clr-text)',
        ...containerProps?.style,
      }}
    >
      <CardCover boardId={targetBoardId} card={card} />
      {/* Labels on top like Trello */}
      {labels.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1" aria-label="Nhãn trên thẻ">
          {labels.map(label => (
            <LabelBadge key={label.id} label={label} />
          ))}
        </div>
      )}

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
              readOnly={pending}
              aria-busy={pending}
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
            {pending && <p role="status" className="sr-only">Đang lưu tên thẻ…</p>}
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
              className="min-w-0 flex-1 font-normal text-[var(--clr-text)]"
            >
              {card.title}
            </span>
            {canUpdate && <div className="flex shrink-0 items-center gap-0.5" data-no-drag>
              <button
                type="button"
                data-no-drag
                onClick={(e) => {
                  e.stopPropagation()
                  openEditor()
                }}
                aria-label={`Chỉnh sửa tiêu đề thẻ ${card.title}`}
                title="Chỉnh sửa tiêu đề thẻ"
                className="shrink-0 rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 focus-visible:opacity-100 hover:bg-[var(--clr-surface-hover)]"
                style={{ color: 'var(--clr-text-muted)' }}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {targetBoardId && <>
                <button
                  ref={actionsButton}
                  type="button"
                  aria-label={`Thao tác thẻ ${card.title}`}
                  aria-haspopup="dialog"
                  aria-expanded={actionsOpen}
                  onClick={() => setActionsOpen(open => !open)}
                  className="rounded p-1 text-[var(--clr-text-muted)] opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 hover:bg-[var(--clr-surface-hover)]"
                >
                  <Ellipsis className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {actionsOpen && <Popover title="Thao tác với thẻ" anchorRef={actionsButton} align="end" onClose={() => setActionsOpen(false)}>
                  <ArchiveButton boardId={targetBoardId} kind="card" id={card.id} />
                </Popover>}
              </>}
            </div>}
          </div>
        )
      )}

      {/* Card footer: DueDate on left, Assignees on right */}
      {(card.dueDate || card.description || (card.assignees && card.assignees.length > 0)) && (
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {card.dueDate && (
              <div aria-live="polite">
                <DueDateBadge value={card.dueDate} overdue={overdue} isDone={done} />
              </div>
            )}
            {card.dueDateUnsaved && (
              <p className="text-[10px]" style={{ color: 'var(--clr-text-muted)' }}>
                {DUE_DATE_UNSAVED}
              </p>
            )}
            {card.description && (
              <span title="Có mô tả" aria-label="Có mô tả" className="inline-flex items-center text-[var(--clr-text-muted)]">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
          {card.assignees && card.assignees.length > 0 && (
            <div className="shrink-0 ml-auto">
              <AssigneeAvatars members={card.assignees} maxVisible={3} className="flex flex-wrap gap-1" />
            </div>
          )}
        </div>
      )}

    </li>
  )
})
