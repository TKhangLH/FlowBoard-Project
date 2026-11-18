import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Modal } from '../../../shared/components/Modal'
import type { Board, BoardCardItem } from '../types/board.types'
import { CardChecklists } from '../checklists/CardChecklists'
import { CardDueDate } from '../due-date/CardDueDate'
import { CardMembers } from '../assignees/CardMembers'
import { CardLabels } from '../labels/CardLabels'
import { useArchiveState } from '../archive/archiveStore'
import { CardActivity } from './CardActivity'
import { CardDescription } from './CardDescription'
import { CardHeader } from './CardHeader'
import { CardSidebar } from './CardSidebar'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'

type CardPopover = 'members' | 'labels' | 'dueDate' | null

function CardDescriptionEditor({ board, card }: { board: Board; card: BoardCardItem }) {
  const canEdit = canBoard(normalizeBoardRole(board.role), 'card:update')
  const [mode, setMode] = useState<'edit' | 'preview'>('preview')
  const [draft, setDraft] = useState(card.description ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const source = card.description ?? ''
  const isDirty = draft !== source

  if (!canEdit && card.description === undefined) {
    return <p role="status">Chưa có dữ liệu mô tả cho thẻ này.</p>
  }

  const save = async () => {
    if (!isDirty || isSaving) return
    setIsSaving(true)
    setError('')
    try {
      const result = await useBoardStore.getState().updateCardDescription(board.id, card.id, draft)
      if (result.success) setMode('preview')
      else setError(result.error || 'Không thể lưu mô tả. Vui lòng thử lại.')
    } catch {
      setError('Không thể lưu mô tả. Vui lòng thử lại.')
    } finally {
      setIsSaving(false)
    }
  }

  return <>
    {canEdit && <div aria-label="Chế độ mô tả" className="flex gap-2">
      <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Edit</button>
      <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</button>
    </div>}
    {canEdit && mode === 'edit'
      ? <label className="block space-y-2">
          <span className="sr-only">Mô tả Markdown</span>
          <textarea aria-label="Mô tả Markdown" value={draft} onChange={event => setDraft(event.target.value)}
            rows={8} spellCheck={false} disabled={isSaving}
            className="w-full resize-y rounded-lg border border-[var(--clr-border-input)] bg-[var(--clr-surface-input)] p-3 font-mono text-sm text-[var(--clr-text)]" />
        </label>
      : <CardDescription description={canEdit ? draft : source} />}
    {canEdit && <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm text-[var(--clr-text-muted)]">
        {isSaving ? 'Đang lưu mô tả…' : isDirty ? 'Có thay đổi chưa lưu.' : 'Mô tả đã được lưu.'}
      </p>
      <div className="flex gap-2">
        <button type="button" disabled={isSaving} onClick={() => { setDraft(source); setMode('preview'); setError('') }}>
          Hủy thay đổi
        </button>
        <button type="button" disabled={isSaving || !isDirty} onClick={() => { void save() }}>
          {isSaving ? 'Đang lưu…' : 'Lưu mô tả'}
        </button>
      </div>
    </div>}
    {error && <p role="alert">{error}</p>}
  </>
}

export function CardDetailsModal({ board, card, onClose, children }: {
  board: Board; card: BoardCardItem; onClose: () => void; children?: ReactNode
}) {
  const [activityRevision, setActivityRevision] = useState(0)
  const [activePopover, setActivePopover] = useState<CardPopover>(null)
  const [toast, setToast] = useState('')
  const [checklistCreateCardId, setChecklistCreateCardId] = useState<string | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const archiveState = useArchiveState(board.id)
  const archivedCard = archiveState.data?.cards.find(item => item.id === card.id)
  const archived = Boolean(archivedCard)
  const listTitle = board.lists.find(list => list.cards.some(item => item.id === card.id))?.title ?? archivedCard?.listTitle ?? ''
  const refreshActivities = () => setActivityRevision(value => value + 1)
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])

  const setPopoverOpen = (popover: Exclude<CardPopover, null>) => (open: boolean) => setActivePopover(open ? popover : null)

  return <Modal title={`Chi tiết thẻ: ${card.title}`} onClose={onClose} className="flow-modal--card" hideHeader
    initialFocusRef={closeButtonRef}>
    <CardHeader board={board} card={card} listTitle={listTitle} archived={archived} onClose={onClose}
      onSaved={refreshActivities} closeButtonRef={closeButtonRef} />
    <div className="flex flex-col gap-6 sm:flex-row">
      <main className="min-w-0 flex-1 space-y-6">
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
          <CardMembers key={`${board.id}:${card.id}`} board={board} card={card}
            open={activePopover === 'members'} onOpenChange={setPopoverOpen('members')} onError={setToast} />
          <CardLabels board={board} card={card}
            open={activePopover === 'labels'} onOpenChange={setPopoverOpen('labels')} onError={setToast} />
          <CardDueDate board={board} card={card} onSaved={refreshActivities} onError={setToast}
            open={activePopover === 'dueDate'} onOpenChange={setPopoverOpen('dueDate')} />
        </div>
        <section aria-label="Mô tả" className="space-y-3">
          <h3 className="font-semibold">Mô tả</h3>
          <CardDescriptionEditor key={`${card.id}:${String(card.description)}`} board={board} card={card} />
        </section>
        <section id="card-checklists" aria-label="Danh sách kiểm tra" className="space-y-3">
          <CardChecklists board={board} card={card} createFormOpen={checklistCreateCardId === card.id}
            onCreateFormClose={() => setChecklistCreateCardId(null)} />
        </section>
        <CardActivity board={board} card={card} activityRevision={activityRevision}>{children}</CardActivity>
      </main>
      <CardSidebar board={board} card={card} archived={archived} onError={setToast} onMoved={refreshActivities} onFocusSection={section => {
        if (section === 'members' || section === 'labels' || section === 'dueDate') {
          setActivePopover(section)
          return
        }
        if (section === 'checklists') setChecklistCreateCardId(card.id)
        document.getElementById('card-checklists')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
      }} />
    </div>
    {toast && <div role="alert" aria-live="assertive"
      className="absolute right-14 top-3 z-[60] max-w-[min(22rem,calc(100%-5rem))] rounded-lg border px-3 py-2 text-sm shadow-lg"
      style={{ backgroundColor: 'var(--clr-surface-card)', borderColor: 'var(--clr-border-subtle)' }}>
      {toast}
      <button type="button" className="ml-2 rounded p-1 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)]"
        aria-label="Đóng thông báo" onClick={() => setToast('')}>×</button>
    </div>}
  </Modal>
}
