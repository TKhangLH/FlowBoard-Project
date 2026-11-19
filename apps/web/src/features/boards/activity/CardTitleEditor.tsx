import { useEffect, useRef, useState } from 'react'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board, BoardCardItem } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { createCardSchema } from '../schemas/cardSchema'

export function CardTitleEditor({ board, card, onSaved }: {
  board: Board; card: BoardCardItem; onSaved: () => void
}) {
  const [draft, setDraft] = useState(card.title)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelBlur = useRef(false)
  const active = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const editable = canBoard(normalizeBoardRole(board.role), 'card:update')

  async function save() {
    if (busy.current || !editable) return
    const list = board.lists.find(item => item.cards.some(value => value.id === card.id))
    const parsed = createCardSchema.safeParse({ title: draft, boardId: board.id, listId: list?.id })
    if (!parsed.success) { setError(parsed.error.issues[0].message); return }
    if (parsed.data.title === card.title) { setDraft(card.title); setError(''); return }
    busy.current = true
    setPending(true); setError('')
    try {
      const result = await useBoardStore.getState().renameCard(board.id, card.id, parsed.data.title)
      if (!active.current) return
      if (result.success) { setDraft(parsed.data.title); onSaved() }
      else setError(result.error || 'Không thể đổi tên thẻ. Vui lòng thử lại.')
    } catch {
      if (active.current) setError('Không thể đổi tên thẻ. Vui lòng thử lại.')
    } finally {
      busy.current = false
      if (active.current) setPending(false)
    }
  }

  return <section aria-label="Tên thẻ" className="min-w-0 flex-1">
    <input
      ref={inputRef}
      aria-label="Tên thẻ"
      className="w-full min-w-0 rounded border border-transparent bg-transparent px-1 py-1 text-xl font-semibold text-[var(--clr-text)] outline-none hover:bg-[var(--clr-surface-hover)] focus:bg-[var(--clr-surface-input)] focus:border-[var(--clr-border-input)] focus:ring-1 focus:ring-indigo-500"
      value={draft}
      readOnly={!editable || pending}
      onChange={event => { setDraft(event.target.value); setError('') }}
      onBlur={() => {
        if (cancelBlur.current) { cancelBlur.current = false; return }
        void save()
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); void save() }
        if (event.key === 'Escape') {
          event.preventDefault()
          cancelBlur.current = true
          setDraft(card.title)
          setError('')
          event.currentTarget.blur()
        }
      }}
      maxLength={100}
    />
    {error && <p role="alert" className="mt-1 text-sm text-red-400">{error}</p>}
    {pending && <p role="status" className="mt-1 text-xs text-[var(--clr-text-muted)]">Đang lưu tên thẻ…</p>}
  </section>
}
