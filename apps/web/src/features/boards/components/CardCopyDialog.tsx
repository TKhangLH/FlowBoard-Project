import { useEffect, useRef, useState } from 'react'
import { Modal } from '../../../shared/components/Modal'
import { ApiError } from '../../../api'
import { canCopyTo, copyCard, readCopyBoards, readCopyLists } from '../api/cardCopyApi'
import type { Board, BoardCardItem, BoardList } from '../types/board.types'

export function CardCopyDialog({ board, card, onClose, onCopied }: {
  board: Board; card: BoardCardItem; onClose: () => void; onCopied: (destination: string) => void
}) {
  const currentList = board.lists.find(list => list.cards.some(item => item.id === card.id))
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof readCopyBoards>>>()
  const [catalogError, setCatalogError] = useState(false)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const [title, setTitle] = useState(card.title)
  const [keepComments, setKeepComments] = useState(false)
  const [boardId, setBoardId] = useState(canCopyTo(board) ? board.id : '')
  const [listId, setListId] = useState(currentList?.id ?? '')
  const [position, setPosition] = useState<number>()
  const [destLists, setDestLists] = useState<{ boardId: string; lists: BoardList[] }>()
  const [listError, setListError] = useState('')
  const [listAttempt, setListAttempt] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const titleRef = useRef<HTMLInputElement>(null)

  const destinations = catalog ?? (canCopyTo(board) && !board.isArchived ? [board] : [])
  const availableLists = (boardId === board.id ? board.lists : destLists?.boardId === boardId ? destLists.lists : [])
    .filter(list => !list.isArchived)
  const destination = destinations.find(item => item.id === boardId)
  const list = availableLists.find(item => item.id === listId) ?? availableLists[0]
  const activeCards = list?.cards.filter(item => !item.isArchived) ?? []
  const sourceIndex = activeCards.findIndex(item => item.id === card.id)
  const index = Math.min(position ?? (sourceIndex >= 0 ? sourceIndex + 1 : activeCards.length), activeCards.length)

  useEffect(() => {
    const controller = new AbortController()
    void readCopyBoards(controller.signal).then(boards => {
      if (controller.signal.aborted) return
      setCatalog(boards)
    }).catch(() => { if (!controller.signal.aborted) setCatalogError(true) })
    return () => controller.abort()
  }, [catalogAttempt])

  useEffect(() => {
    if (!boardId || boardId === board.id) return
    const controller = new AbortController()
    void readCopyLists(boardId, controller.signal).then(lists => {
      if (!controller.signal.aborted) setDestLists({ boardId, lists })
    }).catch(() => { if (!controller.signal.aborted) setListError('Không tải được danh sách đích.') })
    return () => controller.abort()
  }, [board.id, boardId, listAttempt])

  async function submit() {
    if (savingRef.current || !destination || !list || !title.trim() || title.trim().length > 255 || activeCards.length >= 500) return
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      await copyCard(card.id, { boardId, listId: list.id, title: title.trim(), index, keepComments })
      onCopied(`${destination.name} · ${list.title}`)
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Không sao chép được thẻ. Vui lòng thử lại.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return <Modal title="Sao chép thẻ" className="card-copy-modal" initialFocusRef={titleRef} onClose={() => { if (!savingRef.current) onClose() }}>
    <form className="space-y-4" aria-busy={saving} onSubmit={event => { event.preventDefault(); void submit() }}>
      <label className="block text-sm font-medium">Tên thẻ
        <input ref={titleRef} className="label-input" value={title} onChange={event => setTitle(event.target.value)} maxLength={255} required disabled={saving} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={keepComments} onChange={event => setKeepComments(event.target.checked)} disabled={saving} />
        Giữ bình luận
      </label>
      <label className="block text-sm font-medium">Bảng đích
        <select className="label-input" value={destination?.id ?? ''} disabled={saving} onChange={event => {
          setBoardId(event.target.value); setListId(''); setPosition(undefined); setListError('')
        }}>
          <option value="" disabled>Chọn bảng</option>
          {destinations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {catalogError && <p role="alert" className="text-sm text-rose-400">Chưa tải được các bảng khác.{' '}
        <button type="button" className="underline" onClick={() => { setCatalogError(false); setCatalogAttempt(value => value + 1) }}>Thử lại</button></p>}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,auto)] gap-3">
        <label className="block text-sm font-medium">Danh sách đích
          <select className="label-input" value={list?.id ?? ''} disabled={saving || !list} onChange={event => {
            setListId(event.target.value); setPosition(undefined)
          }}>
            {!list && <option value="">{boardId && boardId !== board.id && destLists?.boardId !== boardId && !listError ? 'Đang tải…' : 'Chưa có danh sách'}</option>}
            {availableLists.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Vị trí
          <select className="label-input" value={index} disabled={saving || !list} onChange={event => setPosition(Number(event.target.value))}>
            {Array.from({ length: activeCards.length + 1 }, (_, slot) => <option key={slot} value={slot}>{slot + 1}</option>)}
          </select>
        </label>
      </div>
      {activeCards.length >= 500 && <p role="status" className="text-sm">Danh sách đã đạt số lượng thẻ tối đa.</p>}
      {listError && <p role="alert" className="text-sm text-rose-400">{listError}{' '}
        <button type="button" className="underline" onClick={() => { setListError(''); setListAttempt(value => value + 1) }}>Thử lại</button></p>}
      {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
      <button type="submit" className="board-tool-button board-tool-button--primary w-full"
        disabled={saving || !title.trim() || !destination || !list || activeCards.length >= 500}>{saving ? 'Đang sao chép…' : 'Tạo bản sao'}</button>
    </form>
  </Modal>
}
