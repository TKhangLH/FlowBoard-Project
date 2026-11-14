import { useState } from 'react'
import { Modal } from '../../../shared/components/Modal'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board } from '../types/board.types'
import { useArchiveState, useArchiveStore } from './archiveStore'

export function ArchiveButton({ boardId, kind, id }: { boardId: string; kind: 'card' | 'list'; id: string }) {
  const state = useArchiveState(boardId)
  return <button type="button" className="label-button" disabled={state.pending || state.loading || state.needsRefresh}
    onClick={() => void useArchiveStore.getState().mutate(boardId, kind, id, true)}>
    {state.pending ? 'Đang gửi…' : kind === 'card' ? 'Lưu trữ thẻ' : 'Lưu trữ List'}
  </button>
}

export function ArchiveStatus({ boardId, showLoading = true }: { boardId: string; showLoading?: boolean }) {
  const state = useArchiveState(boardId)
  return <>
    {state.pending && <p role="status">Đang gửi yêu cầu…</p>}
    {showLoading && state.loading && !state.data && (
      <div role="status" className="py-4 space-y-2">
        <p className="text-sm text-[var(--clr-text-muted)] animate-pulse">Đang tải dữ liệu mục đã lưu trữ…</p>
        <div className="h-8 rounded bg-[var(--clr-surface-column)] animate-pulse" />
        <div className="h-8 rounded bg-[var(--clr-surface-column)] animate-pulse" />
      </div>
    )}
    {state.needsRefresh && !state.loading && <p role="status">Thao tác đã được máy chủ xác nhận thành công. Cần đọc lại dữ liệu để cập nhật hiển thị.</p>}
    {state.error && <p role="alert">{state.error}</p>}
    {!state.loading && (state.error || state.needsRefresh) && <button type="button" className="label-button"
      disabled={state.pending} onClick={() => void useArchiveStore.getState().refresh(boardId)}>Thử lại bước đọc dữ liệu</button>}
  </>
}

export function BoardArchiveMenu({ board }: { board: Board }) {
  const [open, setOpen] = useState(false)
  const state = useArchiveState(board.id)
  const role = normalizeBoardRole(board.role)
  const disabled = state.pending || state.loading || state.needsRefresh
  return <>
    <details className="mb-4">
      <summary className="cursor-pointer">Menu Board</summary>
      <button type="button" className="label-button mt-2" onClick={() => {
        setOpen(true)
        void useArchiveStore.getState().refresh(board.id)
      }}>Mục đã lưu trữ</button>
    </details>
    {open && <Modal title="Mục đã lưu trữ" onClose={() => setOpen(false)}>
      <ArchiveStatus boardId={board.id} />
      {state.data && <div className={state.loading ? 'opacity-50 pointer-events-none transition-opacity' : ''}>
        {!state.data.cards.length && !state.data.lists.length && !state.loading && <p role="status">Chưa có mục nào được lưu trữ.</p>}
        <section aria-label="List đã lưu trữ" className="space-y-3">
          <h3 className="font-semibold">List đã lưu trữ</h3>
          <ul>{state.data.lists.map(list => <li key={list.id} className="flex items-center justify-between gap-3 py-2 border-b border-[var(--clr-border-subtle)] last:border-b-0">
            <span className="min-w-0 break-words">{list.title}</span>
            {canBoard(role, 'list:update') && <button type="button" className="label-button" disabled={disabled}
              aria-label={`Khôi phục List ${list.title}`}
              onClick={() => void useArchiveStore.getState().mutate(board.id, 'list', list.id, false)}>Khôi phục</button>}
          </li>)}</ul>
        </section>
        <section aria-label="Thẻ đã lưu trữ" className="space-y-3 mt-4">
          <h3 className="font-semibold">Thẻ đã lưu trữ</h3>
          <ul>{state.data.cards.map(card => {
            const isParentArchived = state.data?.lists.some(l => l.id === card.listId)
            return (
              <li key={card.id} className="flex items-center justify-between gap-3 py-2 border-b border-[var(--clr-border-subtle)] last:border-b-0">
                <span className="min-w-0 break-words">
                  {card.title}
                  <small className="block text-[var(--clr-text-muted)]">List: {card.listTitle}</small>
                  {isParentArchived && (
                    <small className="block text-amber-400 font-medium">Danh sách "{card.listTitle}" đang bị lưu trữ</small>
                  )}
                </span>
                {canBoard(role, 'card:update') && <button type="button" className="label-button"
                  disabled={disabled || isParentArchived}
                  title={isParentArchived ? `Cần khôi phục danh sách ${card.listTitle} trước` : undefined}
                  aria-label={`Khôi phục thẻ ${card.title}`}
                  onClick={() => void useArchiveStore.getState().mutate(board.id, 'card', card.id, false)}>Khôi phục</button>}
              </li>
            )
          })}</ul>
        </section>
      </div>}
    </Modal>}
  </>
}
