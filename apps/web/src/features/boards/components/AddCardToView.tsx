import { useId, useRef, useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { Modal } from '../../../shared/components/Modal'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { DUE_DATE_ERROR, parseDueDate } from '../due-date/dueDate'
import { useBoardStore } from '../stores/useBoardStore'
import { useCardSession } from '../useCardResource'

export function AddCardToView({ boardId, allowDueDate }: { boardId: string; allowDueDate: boolean }) {
  const board = useBoardStore(state => state.getBoardById(boardId))
  const session = useCardSession()
  if (!board || board.isArchived || !canBoard(normalizeBoardRole(board.role), 'card:create')) return null

  const lists = board.lists.filter(list => !list.isArchived)
  return <CreateCardControl key={session} boardId={boardId} lists={lists} allowDueDate={allowDueDate} />
}

function CreateCardControl({ boardId, lists, allowDueDate }: {
  boardId: string; lists: { id: string; title: string }[]; allowDueDate: boolean
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [preferredListId, setPreferredListId] = useState('')
  const [date, setDate] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const headingId = useId()
  const listId = lists.some(list => list.id === preferredListId) ? preferredListId : lists[0]?.id

  function close() {
    if (savingRef.current) return
    setOpen(false)
    setTitle('')
    setDate('')
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current || !listId || !title.trim()) return
    const [day, time] = date.split('T')
    const deadline = date && allowDueDate ? parseDueDate({ date: day, time }) : undefined
    if (deadline === null) {
      setError(DUE_DATE_ERROR)
      return
    }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const result = await useBoardStore.getState().addCard(boardId, listId, title, deadline)
      if (result.success) {
        savingRef.current = false
        close()
      } else {
        setError(result.error ?? 'Không thể tạo thẻ. Vui lòng thử lại.')
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
    <button type="button" className="board-tool-button" disabled={!listId} onClick={() => setOpen(true)}>
      <Plus className="h-4 w-4" aria-hidden="true" />Thêm thẻ
    </button>
    {!listId && <span className="text-xs text-[var(--clr-text-muted)]">Tạo danh sách trong tab Bảng trước khi thêm thẻ.</span>}
    {open && <Modal title="Thêm thẻ" initialFocusRef={titleRef} closeDisabled={saving} onClose={close}>
      <form className="space-y-4" onSubmit={event => void submit(event)} aria-busy={saving}>
        <label className="block text-sm" htmlFor={headingId}>Tiêu đề thẻ</label>
        <input id={headingId} ref={titleRef} className="label-input w-full" required maxLength={255}
          value={title} onChange={event => setTitle(event.target.value)} disabled={saving} />
        <label className="block text-sm">Danh sách
          <select className="label-input mt-1 w-full" value={listId ?? ''} disabled={saving || !listId}
            onChange={event => setPreferredListId(event.target.value)}>
            {lists.map(list => <option key={list.id} value={list.id}>{list.title}</option>)}
          </select>
        </label>
        {allowDueDate && <label className="block text-sm">Hạn chót
          <input type="datetime-local" className="label-input mt-1 w-full" value={date}
            onChange={event => setDate(event.target.value)} disabled={saving} />
        </label>}
        {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="board-tool-button" disabled={saving} onClick={close}>Hủy</button>
          <button type="submit" className="board-tool-button board-tool-button--primary"
            disabled={saving || !listId || !title.trim()}>{saving ? 'Đang thêm…' : 'Thêm thẻ'}</button>
        </div>
      </form>
    </Modal>}
  </div>
}
