import { useRef, useState } from 'react'
import { CalendarDays, Plus } from 'lucide-react'
import type { Board, BoardCardItem } from '../types/board.types'
import { Popover } from '../components/Popover'
import { canEditDueDate, dueDatePickerValues, DUE_DATE_UNSAVED, isDoneList, parseDueDate } from './dueDate'
import { dueDateData } from './dueDateData'
import { DueDateBadge } from './DueDateBadge'
import { useDueDate } from './useDueDate'
import { useBoardStore } from '../stores/useBoardStore'

function patchCardDueDate(boardId: string, cardId: string, dueDate: string | null | undefined) {
  useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id !== boardId ? board : {
    ...board, lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => card.id === cardId
      ? { ...card, dueDate } : card) })),
  }) }))
}

export function CardDueDate({ board, card, open, onOpenChange, onSaved, onError, compact = false }: {
  board: Board
  card: BoardCardItem
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSaved?: () => void
  onError?: (message: string) => void
  compact?: boolean
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const [draft, setDraft] = useState(() => dueDatePickerValues(card.dueDate))
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState<string | undefined>()
  const [pending, setPending] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)
  const isOpen = open ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  const editable = canEditDueDate(board)
  const done = isDoneList(board.lists.find(list => list.cards.some(item => item.id === card.id)))
  const overdue = useDueDate(card.dueDate, done)

  function showPopover() {
    setDraft(dueDatePickerValues(card.dueDate))
    setError('')
    setErrorCode(undefined)
    setOpen(!isOpen)
  }

  function closePopover() {
    setDraft(dueDatePickerValues(card.dueDate))
    setError('')
    setErrorCode(undefined)
    setOpen(false)
  }

  async function submit(remove = false) {
    if (busy.current || !editable) return
    const optimisticValue = remove ? null : parseDueDate(draft)
    if (!remove && optimisticValue === null) {
      setError('Vui lòng chọn ngày và giờ thực tế hợp lệ.')
      setErrorCode('INVALID_DATE')
      return
    }

    busy.current = true
    setPending(true)
    setError('')
    setErrorCode(undefined)
    const previousValue = card.dueDate
    patchCardDueDate(board.id, card.id, optimisticValue)
    const result = await (remove
      ? dueDateData.remove(board.id, card.id)
      : dueDateData.save(board.id, card.id, draft))
    if (result.success) {
      setDraft(dueDatePickerValues(optimisticValue))
      setErrorCode(undefined)
      setOpen(false)
      onSaved?.()
    } else {
      const current = useBoardStore.getState().boards.find(item => item.id === board.id)
        ?.lists.flatMap(list => list.cards).find(item => item.id === card.id)
      if (current?.dueDate === optimisticValue) patchCardDueDate(board.id, card.id, previousValue)
      setError(result.error)
      setErrorCode(result.code)
      onError?.(result.error)
    }
    busy.current = false
    setPending(false)
  }

  return <section aria-label="Ngày hết hạn" className="relative min-w-0 space-y-2">
    {!compact && <h3 className="text-xs font-medium text-[var(--clr-text-muted)]">Ngày hết hạn</h3>}
    <div className="flex min-h-8 flex-wrap items-center gap-2">
      {card.dueDate && <DueDateBadge value={card.dueDate} overdue={overdue} />}
      {editable && <button ref={triggerRef} type="button" aria-label="Ngày hết hạn" aria-expanded={isOpen}
        className={`inline-flex h-8 items-center justify-center rounded-full bg-[var(--clr-surface-badge)] text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--clr-accent-soft-border)] ${card.dueDate ? 'w-8' : 'gap-2 px-3 text-sm'}`}
        onClick={showPopover}>
        {card.dueDate ? <Plus className="h-4 w-4" aria-hidden="true" />
          : <><CalendarDays className="h-4 w-4" aria-hidden="true" /><span>Thêm ngày</span></>}
      </button>}
    </div>
    {card.dueDateUnsaved && <p role="status" className="text-xs">{DUE_DATE_UNSAVED}</p>}
    {isOpen && editable && <Popover title="Ngày hết hạn" anchorRef={triggerRef} onClose={closePopover}>
      <form noValidate className="space-y-3" onSubmit={event => { event.preventDefault(); void submit() }}>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">Ngày
            <input autoFocus type="date" className="label-input" value={draft.date}
              onChange={event => { setDraft({ ...draft, date: event.target.value }); setError(''); setErrorCode(undefined) }} />
          </label>
          <label className="text-sm">Giờ
            <input type="time" step="60" className="label-input" value={draft.time}
              onChange={event => { setDraft({ ...draft, time: event.target.value }); setError(''); setErrorCode(undefined) }} />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--clr-text-muted)]" title="Sắp có">
          <input type="checkbox" aria-label="Hoàn thành" disabled />
          Hoàn thành
        </label>
        {/* TODO(BE): Cần field/API lưu trạng thái hoàn thành của ngày hết hạn. */}
        {error && <p role="alert" data-error-code={errorCode} className="text-sm text-red-400">{error}</p>}
        {pending && <p role="status" className="text-xs text-[var(--clr-text-muted)]">Đang lưu…</p>}
        <div className="flex items-center gap-2">
          <button type="submit" className="label-button" disabled={pending}>Lưu</button>
          <button type="button" className="label-button" disabled={pending} onClick={closePopover}>Hủy</button>
          {card.dueDate && <button type="button" className="label-button ml-auto" disabled={pending}
            onClick={() => { void submit(true) }}>Xóa</button>}
        </div>
      </form>
    </Popover>}
  </section>
}
