import { useState } from 'react'
import type { Board, BoardCardItem } from '../types/board.types'
import { canEditDueDate, dueDatePickerValues, DUE_DATE_UNSAVED, isDoneList } from './dueDate'
import { dueDateData } from './dueDateData'
import { DueDateBadge } from './DueDateBadge'
import { useDueDate } from './useDueDate'

export function CardDueDate({ board, card }: { board: Board; card: BoardCardItem }) {
  const editable = canEditDueDate(board)
  const done = isDoneList(board.lists.find(list => list.cards.some(item => item.id === card.id)))
  const overdue = useDueDate(card.dueDate, done)
  return <section aria-label="Hạn chót của thẻ" className="mt-6 space-y-3 border-t pt-4" style={{ borderColor: 'var(--clr-border-subtle)' }}>
    <h3 className="font-semibold">Ngày hết hạn</h3>
    <div aria-live="polite"><DueDateBadge value={card.dueDate} overdue={overdue} /></div>
    {!card.dueDate && <p className="text-sm">Chưa đặt hạn chót.</p>}
    {card.dueDateUnsaved && <p role="status" className="text-xs">{DUE_DATE_UNSAVED}</p>}
    {editable && <DueDateEditor key={`${board.id}:${card.id}`} boardId={board.id} card={card} />}
  </section>
}

function DueDateEditor({ boardId, card }: { boardId: string; card: BoardCardItem }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ date: '', time: '' })
  const [error, setError] = useState('')
  const close = () => { setEditing(false); setError('') }
  return <>
    {!editing && <button type="button" className="label-button" onClick={() => {
      setDraft(dueDatePickerValues(card.dueDate)); setError(''); setEditing(true)
    }}>Ngày hết hạn</button>}
    {editing && <form noValidate className="space-y-3" onSubmit={event => {
      event.preventDefault()
      const result = dueDateData.save(boardId, card.id, draft)
      if (result.success) close()
      else setError(result.error)
    }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label>Ngày<input type="date" className="label-input" autoFocus value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></label>
        <label>Giờ<input type="time" step="60" className="label-input" value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} /></label>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="label-button">Lưu</button>
        <button type="button" className="label-button" onClick={close}>Hủy</button>
        {card.dueDate && <button type="button" className="label-button" onClick={() => {
          const result = dueDateData.remove(boardId, card.id)
          if (result.success) close()
          else setError(result.error)
        }}>Xóa ngày hết hạn</button>}
      </div>
    </form>}
  </>
}
