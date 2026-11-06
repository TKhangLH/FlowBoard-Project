import { useEffect, useRef, useState } from 'react'
import { isMockMode } from '../../../dataMode'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board, BoardCardItem } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { createCardSchema } from '../schemas/cardSchema'

export function CardTitleEditor({ board, card, onSaved }: {
  board: Board; card: BoardCardItem; onSaved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(card.title)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const active = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const editable = canBoard(normalizeBoardRole(board.role), 'card:update') && !isMockMode()

  async function save() {
    if (busy.current || !editable) return
    const list = board.lists.find(item => item.cards.some(value => value.id === card.id))
    const parsed = createCardSchema.safeParse({ title: draft, boardId: board.id, listId: list?.id })
    if (!parsed.success) { setError(parsed.error.issues[0].message); return }
    if (parsed.data.title === card.title) { setEditing(false); return }
    busy.current = true
    setPending(true); setError('')
    try {
      const result = await useBoardStore.getState().renameCard(board.id, card.id, parsed.data.title)
      if (!active.current) return
      if (result.success) { setEditing(false); onSaved() }
      else setError(result.error || 'Không thể đổi tên thẻ. Vui lòng thử lại.')
    } catch {
      if (active.current) setError('Không thể đổi tên thẻ. Vui lòng thử lại.')
    } finally {
      busy.current = false
      if (active.current) setPending(false)
    }
  }

  if (!editable) return null
  return <section aria-label="Tên thẻ" className="mb-5 space-y-3">
    {!editing && <button type="button" className="label-button" onClick={() => {
      setDraft(card.title); setError(''); setEditing(true)
    }}>Đổi tên thẻ</button>}
    {editing && <form onSubmit={event => { event.preventDefault(); void save() }}>
      <fieldset disabled={pending} aria-busy={pending} className="space-y-2">
        <label>Tên thẻ<input autoFocus className="label-input" value={draft} onChange={event => setDraft(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        {pending && <p role="status">Đang lưu tên thẻ…</p>}
        <button type="submit" className="label-button">Lưu tên thẻ</button>
        <button type="button" className="label-button" onClick={() => setEditing(false)}>Hủy đổi tên</button>
      </fieldset>
    </form>}
  </section>
}
