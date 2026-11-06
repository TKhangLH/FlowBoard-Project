import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board, BoardCardItem } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { createCardSchema } from '../schemas/cardSchema'
import { serverPositionSchema } from '../dnd/position'

const responseSchema = z.object({ data: z.object({
  id: z.string().uuid(), listId: z.string().uuid(), title: z.string(),
  position: serverPositionSchema, dueDate: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}) })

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
    if (!z.string().uuid().safeParse(card.id).success) { setError('Thẻ chưa có mã API hợp lệ.'); return }
    if (parsed.data.title === card.title) { setEditing(false); return }
    busy.current = true
    setPending(true); setError('')
    const session = useAuthStore.getState()
    let token = session.token
    const isSessionCurrent = () => {
      const current = useAuthStore.getState()
      return current.user === session.user && current.isAuthenticated === session.isAuthenticated && current.token === token
    }
    try {
      const response = await apiRequest<unknown>(`/api/cards/${encodeURIComponent(card.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: parsed.data.title }),
      }, {
        accessToken: token, isSessionCurrent, refreshScope: session,
        onAccessToken: value => { token = value; useAuthStore.setState({ token: value }) },
        onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
      })
      if (!isSessionCurrent()) return
      const result = responseSchema.safeParse(response)
      if (!result.success || result.data.data.id !== card.id || result.data.data.title !== parsed.data.title) {
        throw new ApiError('Phản hồi đổi tên thẻ không hợp lệ.', 502, 'INVALID_RESPONSE')
      }
      const current = useBoardStore.getState().getBoardById(board.id)
      const currentCard = current?.lists.flatMap(item => item.cards).find(value => value.id === card.id)
      if (!current || current.workspaceId !== board.workspaceId || !canBoard(normalizeBoardRole(current.role), 'card:update')
        || !current.lists.some(item => item.id === result.data.data.listId) || currentCard?.title !== card.title) {
        throw new ApiError('Thẻ hoặc quyền truy cập đã thay đổi. Vui lòng mở lại thẻ.', 409, 'STALE_RESPONSE')
      }
      // Update only the title. Recover a missing legacy key only when the server
      // response still refers to the current List; preserve concurrent DnD/labels.
      const dto = result.data.data
      useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id === board.id ? {
        ...item, lists: item.lists.map(column => ({ ...column, cards: column.cards.map(value => value.id === card.id
          ? { ...value, title: dto.title, ...(!serverPositionSchema.safeParse(value.position).success && column.id === dto.listId ? { position: dto.position } : {}) } : value) })),
      } : item) }))
      if (active.current) { setEditing(false); onSaved() }
    } catch (failure) {
      if (active.current) setError(failure instanceof ApiError ? failure.message : 'Không thể đổi tên thẻ. Vui lòng thử lại.')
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
