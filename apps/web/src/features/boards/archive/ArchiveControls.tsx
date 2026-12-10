import { useEffect, useMemo, useState } from 'react'
import { Archive, Search, X } from 'lucide-react'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board } from '../types/board.types'
import { useArchiveState, useArchiveStore } from './archiveStore'
import { DeleteArchivedCardButton } from './DeleteArchivedCardButton'

export function ArchiveButton({ boardId, kind, id }: { boardId: string; kind: 'card' | 'list'; id: string }) {
  const state = useArchiveState(boardId)
  return <>
    <button type="button" className="label-button" disabled={state.pending || state.loading || state.needsRefresh}
      aria-label={kind === 'card' ? 'Lưu trữ thẻ' : 'Lưu trữ List'}
      onClick={() => void useArchiveStore.getState().mutate(boardId, kind, id, true)}>
      {state.pending ? 'Đang gửi…' : kind === 'card' ? 'Lưu trữ thẻ' : 'Lưu trữ danh sách'}
    </button>
    {state.error && <p role="alert" className="mt-1 text-xs text-rose-400">{state.error}</p>}
  </>
}

export function ArchiveStatus({ boardId, showLoading = true }: { boardId: string; showLoading?: boolean }) {
  const state = useArchiveState(boardId)
  return <>
    {state.pending && !state.deletingCardId && <p role="status" className="sr-only">Đang gửi yêu cầu…</p>}
    {showLoading && state.loading && !state.data && <div role="status" className="space-y-3 py-4">
      <span className="sr-only">Đang tải dữ liệu mục đã lưu trữ…</span>
      {[0, 1, 2, 3].map(item => <div key={item} className="h-16 animate-pulse rounded-lg bg-[var(--clr-surface-column)]" />)}
    </div>}
    {state.needsRefresh && !state.loading && <p role="status">Thao tác đã được máy chủ xác nhận thành công. Cần đọc lại dữ liệu để cập nhật hiển thị.</p>}
    {state.error && <p role="alert">{state.error}</p>}
    {!state.loading && (state.error || state.needsRefresh) && <button type="button" className="label-button"
      disabled={state.pending} onClick={() => void useArchiveStore.getState().refresh(boardId)}>Thử lại bước đọc dữ liệu</button>}
  </>
}

type ArchiveTab = 'cards' | 'lists'
export function BoardArchiveMenu({ board }: { board: Board }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<ArchiveTab>('cards')
  const [search, setSearch] = useState('')
  const [toast, setToast] = useState('')
  const state = useArchiveState(board.id)
  const role = normalizeBoardRole(board.role)
  const disabled = state.pending || state.loading || state.needsRefresh
  const term = search.trim().toLocaleLowerCase('vi')
  const cards = useMemo(() => (state.data?.cards ?? []).filter(card => `${card.title} ${card.listTitle}`.toLocaleLowerCase('vi').includes(term)), [state.data?.cards, term])
  const lists = useMemo(() => (state.data?.lists ?? []).filter(list => list.title.toLocaleLowerCase('vi').includes(term)), [state.data?.lists, term])
  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])
  async function restore(kind: 'card' | 'list', id: string, title: string) {
    await useArchiveStore.getState().mutate(board.id, kind, id, false)
    const latest = useArchiveStore.getState().boards[board.id]?.data
    const stillArchived = kind === 'card' ? latest?.cards.some(item => item.id === id) : latest?.lists.some(item => item.id === id)
    if (latest && !stillArchived) setToast(`Đã gửi “${title}” về bảng.`)
  }

  return <>
    <button type="button" aria-label="Mở mục đã lưu trữ" title="Mục đã lưu trữ" className="rounded p-2 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)]"
      onClick={() => { setOpen(true); void useArchiveStore.getState().refresh(board.id) }}><Archive className="h-4 w-4" aria-hidden="true" /></button>
    {open && <div className="fixed inset-0 z-50 bg-black/50" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false) }}>
      <aside role="dialog" aria-modal="true" aria-label="Mục đã lưu trữ" className="ml-auto flex h-full w-full max-w-[400px] flex-col border-l p-4 shadow-2xl" style={{ background: 'var(--clr-surface-card)', borderColor: 'var(--clr-border)' }}>
        <header className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Mục đã lưu trữ</h2>
          <button type="button" className="rounded p-2 hover:bg-[var(--clr-surface-hover)]" aria-label="Đóng mục đã lưu trữ" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button>
        </header>
        <ArchiveStatus boardId={board.id} />
        {toast && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">{toast}</p>}
        <div className="my-3 flex border-b border-[var(--clr-border)]" role="tablist" aria-label="Loại mục đã lưu trữ">
          <button role="tab" aria-selected={tab === 'cards'} className={`flex-1 border-b-2 px-2 py-2 text-sm ${tab === 'cards' ? 'border-indigo-500' : 'border-transparent text-[var(--clr-text-muted)]'}`} onClick={() => setTab('cards')}>Thẻ ({state.data?.cards.length ?? 0})</button>
          <button role="tab" aria-selected={tab === 'lists'} className={`flex-1 border-b-2 px-2 py-2 text-sm ${tab === 'lists' ? 'border-indigo-500' : 'border-transparent text-[var(--clr-text-muted)]'}`} onClick={() => setTab('lists')}>Danh sách ({state.data?.lists.length ?? 0})</button>
        </div>
        <label className="mb-3 flex items-center gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--clr-border)' }}>
          <Search className="h-4 w-4 text-[var(--clr-text-muted)]" aria-hidden="true" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Tìm mục đã lưu trữ" aria-label="Tìm mục đã lưu trữ" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        <div className={`min-h-0 flex-1 overflow-y-auto ${state.loading && state.data ? 'opacity-50' : ''}`}>
          {state.data && tab === 'cards' && (cards.length ? <ul className="space-y-2">{cards.map(card => {
            const isParentArchived = state.data?.lists.some(list => list.id === card.listId)
            return <li key={card.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--clr-border)' }}>
              <div className="font-medium">{card.title}</div><small className="text-[var(--clr-text-muted)]">List: {card.listTitle}{card.updatedAt ? ` · Lưu trữ lúc ${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(card.updatedAt))}` : ''}</small>
              {isParentArchived && <p className="mt-1 text-xs text-amber-400">Danh sách “{card.listTitle}” cũng sẽ được khôi phục.</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {canBoard(role, 'card:update') && <button type="button" className="label-button" disabled={disabled || isParentArchived}
                  aria-label={`Gửi về bảng thẻ ${card.title}`} onClick={() => void restore('card', card.id, card.title)}>Gửi về bảng</button>}
                <DeleteArchivedCardButton board={board} card={card} onDeleted={() => setToast(`Đã xóa “${card.title}”.`)} />
              </div>
            </li>
          })}</ul> : <p role="status" className="py-6 text-center text-sm text-[var(--clr-text-muted)]">{term ? 'Không tìm thấy thẻ phù hợp.' : 'Chưa có thẻ được lưu trữ.'}</p>)}
          {state.data && tab === 'lists' && (lists.length ? <ul className="space-y-2">{lists.map(list => <li key={list.id} className="flex items-center justify-between gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--clr-border)' }}>
            <span className="min-w-0 break-words font-medium">{list.title}{list.updatedAt && <small className="mt-1 block font-normal text-[var(--clr-text-muted)]">Lưu trữ lúc {new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(list.updatedAt))}</small>}</span>
            {canBoard(role, 'list:update') && <button type="button" className="label-button" disabled={disabled} aria-label={`Gửi về bảng danh sách ${list.title}`}
              onClick={() => void restore('list', list.id, list.title)}>Gửi về bảng</button>}
          </li>)}</ul> : <p role="status" className="py-6 text-center text-sm text-[var(--clr-text-muted)]">{term ? 'Không tìm thấy danh sách phù hợp.' : 'Chưa có danh sách được lưu trữ.'}</p>)}
        </div>
      </aside>
    </div>}
  </>
}
