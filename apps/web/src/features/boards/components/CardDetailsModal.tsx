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
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'
import { CardComments } from '../comments/CardComments'
import { CalendarDays, CheckSquare, Tag, UserRound } from 'lucide-react'

type CardPopover = 'members' | 'labels' | 'dueDate' | null

function CardDescriptionEditor({ board, card }: { board: Board; card: BoardCardItem }) {
  const canEdit = canBoard(normalizeBoardRole(board.role), 'card:update')
  const [editing, setEditing] = useState(false)
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [draft, setDraft] = useState(card.description ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const source = card.description ?? ''
  const isDirty = draft !== source
  useEffect(() => {
    if (!editing) return
    textareaRef.current?.focus()
    const textarea = textareaRef.current
    if (textarea) {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length)
      textarea.style.height = '120px'
      textarea.style.height = `${Math.min(textarea.scrollHeight, window.innerHeight * 0.5)}px`
    }
  }, [editing])
  useEffect(() => {
    if (!saved) return
    const timer = window.setTimeout(() => setSaved(false), 2000)
    return () => window.clearTimeout(timer)
  }, [saved])

  const save = async () => {
    if (!isDirty || isSaving) return
    setIsSaving(true)
    setError('')
    try {
      const result = await useBoardStore.getState().updateCardDescription(board.id, card.id, draft)
      if (result.success) {
        setEditing(false)
        setSaved(true)
        setMode('preview')
      }
      else setError(result.error || 'Không thể lưu mô tả. Vui lòng thử lại.')
    } catch {
      setError('Không thể lưu mô tả. Vui lòng thử lại.')
    } finally {
      setIsSaving(false)
    }
  }

  return <>
    {!editing && (
      source.trim()
        ? <div
            className={canEdit ? 'cursor-text rounded-lg' : undefined}
            onClick={canEdit ? () => { setDraft(source); setMode('edit'); setEditing(true); setError('') } : undefined}
          >
            <CardDescription description={source} />
          </div>
        : canEdit
          ? <button type="button" onClick={() => { setDraft(source); setMode('edit'); setEditing(true) }}
              className="w-full rounded-lg border border-dashed px-3 py-3 text-left text-sm text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)]"
              style={{ borderColor: 'var(--clr-border)' }}>
              Thêm mô tả chi tiết hơn...
            </button>
          : null
    )}
    {editing && canEdit && (
      <div onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          if (!isDirty) {
            setDraft(source)
            setEditing(false)
            setError('')
          }
        }
      }}>
        <div role="tablist" aria-label="Chế độ mô tả" className="mb-2 flex gap-1 border-b" style={{ borderColor: 'var(--clr-border)' }}>
          {(['edit', 'preview'] as const).map(tab => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={mode === tab}
              tabIndex={mode === tab ? 0 : -1}
              onKeyDown={event => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault()
                  setMode(tab === 'edit' ? 'preview' : 'edit')
                  requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[role="tab"][aria-selected="true"]`)?.focus())
                }
              }}
              onClick={() => setMode(tab)}
              className={`px-3 py-2 text-sm ${mode === tab ? 'border-b-2 border-indigo-500 font-semibold text-[var(--clr-text)]' : 'text-[var(--clr-text-muted)]'}`}
            >
              {tab === 'edit' ? 'Soạn thảo' : 'Xem trước'}
            </button>
          ))}
        </div>
        {mode === 'edit'
          ? <textarea
              ref={textareaRef}
              aria-label="Mô tả Markdown"
              value={draft}
              onChange={event => {
                setDraft(event.target.value)
                event.currentTarget.style.height = '120px'
                event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, window.innerHeight * 0.5)}px`
              }}
              spellCheck={false}
              disabled={isSaving}
              className="card-description__textarea"
              style={{ minHeight: 120, maxHeight: '50vh', overflowY: 'auto', resize: 'none' }}
            />
          : draft.trim()
            ? <CardDescription description={draft} />
            : <p className="text-sm text-[var(--clr-text-muted)]">Không có nội dung để xem trước.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={isSaving || !isDirty} onClick={() => void save()}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
            {isSaving ? 'Đang lưu...' : 'Lưu'}
          </button>
          <button type="button" disabled={isSaving} onClick={() => {
            setDraft(source)
            setEditing(false)
            setMode('preview')
            setError('')
          }} className="rounded-lg border px-3 py-1.5 text-sm" style={{ borderColor: 'var(--clr-border)' }}>
            Hủy
          </button>
          {isDirty && <p role="status" className="text-xs text-[var(--clr-text-muted)]">Có thay đổi chưa lưu</p>}
          {saved && <p role="status" className="text-xs text-emerald-400">Đã lưu</p>}
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-rose-400">{error}</p>}
      </div>
    )}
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
    <div className="card-detail-layout flex flex-col gap-6 md:flex-row">
      <main className="card-detail-column min-w-0 flex-1 space-y-6">
        <div className="flex flex-wrap gap-2" aria-label="Hành động với thẻ">
          <button type="button" className="label-button inline-flex items-center gap-2" onClick={() => setActivePopover(activePopover === 'members' ? null : 'members')}>
            <UserRound className="h-4 w-4" aria-hidden="true" />Thành viên
          </button>
          <button type="button" className="label-button inline-flex items-center gap-2" onClick={() => setActivePopover(activePopover === 'labels' ? null : 'labels')}>
            <Tag className="h-4 w-4" aria-hidden="true" />Nhãn
          </button>
          <button type="button" className="label-button inline-flex items-center gap-2" onClick={() => setChecklistCreateCardId(card.id)}>
            <CheckSquare className="h-4 w-4" aria-hidden="true" />Danh sách kiểm tra
          </button>
          <button type="button" className="label-button inline-flex items-center gap-2" onClick={() => setActivePopover(activePopover === 'dueDate' ? null : 'dueDate')}>
            <CalendarDays className="h-4 w-4" aria-hidden="true" />Ngày hết hạn
          </button>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
          {(card.assignees?.length || activePopover === 'members') && (
            <CardMembers compact key={`${board.id}:${card.id}`} board={board} card={card}
              open={activePopover === 'members'} onOpenChange={setPopoverOpen('members')} onError={setToast} />
          )}
          {(card.labelIds?.length || activePopover === 'labels') && (
            <CardLabels compact board={board} card={card}
              open={activePopover === 'labels'} onOpenChange={setPopoverOpen('labels')} onError={setToast} />
          )}
          {(card.dueDate || activePopover === 'dueDate') && (
            <CardDueDate compact board={board} card={card} onSaved={refreshActivities} onError={setToast}
              open={activePopover === 'dueDate'} onOpenChange={setPopoverOpen('dueDate')} />
          )}
        </div>
        <section aria-label="Mô tả" className="space-y-3">
          <h3 className="font-semibold">Mô tả</h3>
          <CardDescriptionEditor key={`${card.id}:${String(card.description)}`} board={board} card={card} />
        </section>
        <section id="card-checklists" aria-label="Danh sách kiểm tra" className="space-y-3">
          <CardChecklists board={board} card={card} createFormOpen={checklistCreateCardId === card.id}
            onCreateFormClose={() => setChecklistCreateCardId(null)} />
        </section>
      </main>
      <aside className="card-detail-column min-w-0 space-y-6 md:w-[320px] md:shrink-0" aria-label="Bình luận và hoạt động">
        <section aria-label="Bình luận" className="space-y-3">
          <h3 className="font-semibold">Bình luận</h3>
          <CardComments board={board} card={card} />
        </section>
        <CardActivity card={card} activityRevision={activityRevision}>{children}</CardActivity>
      </aside>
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
