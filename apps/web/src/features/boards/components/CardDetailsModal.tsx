import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useCardSession } from '../useCardResource'
import type { ReactNode } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { Modal } from '../../../shared/components/Modal'
import type { Board, BoardCardItem } from '../types/board.types'
import { CardChecklists } from '../checklists/CardChecklists'
import { CardDueDate } from '../due-date/CardDueDate'
import { CardMembers } from '../assignees/CardMembers'
import { CardLabels } from '../labels/CardLabels'
import { useArchiveState } from '../archive/archiveStore'
import { CardActivity } from './CardActivity'
import { useBoardViewCache } from '../boardViewCacheState'
import { CardDescription } from './CardDescription'
import { CardHeader } from './CardHeader'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'
import { CardSidebar } from './CardSidebar'
import { CardAttachments } from '../attachments/CardAttachments'
import { CardCover } from '../attachments/CardCover'
import { CardCopyDialog } from './CardCopyDialog'

type CardPopover = 'members' | 'labels' | 'dueDate' | 'cover' | null

function CardDescriptionEditor({ board, card, onError }: { board: Board; card: BoardCardItem; onError: (message: string) => void }) {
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
    if (!canEdit || !isDirty || isSaving) return
    setIsSaving(true)
    setError('')
    try {
      const result = await useBoardStore.getState().updateCardDescription(board.id, card.id, draft)
      if (result.success) {
        setEditing(false)
        setSaved(true)
        setMode('preview')
      }
      else {
        const message = result.error || 'Không thể lưu mô tả. Vui lòng thử lại.'
        setError(message)
        if (!canBoard(normalizeBoardRole(useBoardStore.getState().getBoardById(board.id)?.role), 'card:update')) onError(message)
      }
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

type CardDetailsProps = {
  board: Board; card: BoardCardItem; onClose: () => void; children?: ReactNode
}

export function CardDetailsModal(props: CardDetailsProps) {
  const session = useCardSession()
  const [openingSession] = useState(session)
  const dismissed = useRef(false)
  const trackedBoard = useBoardStore(state => state.getBoardById(props.board.id))
  const [wasTracked] = useState(Boolean(trackedBoard))
  const obsolete = wasTracked && !trackedBoard
  const onClose = props.onClose
  useEffect(() => {
    if (!obsolete || dismissed.current) return
    dismissed.current = true
    onClose()
  }, [obsolete, onClose])
  if (obsolete) return null
  const board = session === openingSession ? props.board : { ...props.board, role: undefined }
  return <CardDetailsContent key={`${props.board.id}:${props.card.id}:${session}`} {...props} board={board} />
}

function CardDetailsContent({ board, card, onClose, children }: CardDetailsProps) {
  const [activityRevision, setActivityRevision] = useState(0)
  const [copyCardId, setCopyCardId] = useState<string | null>(null)
  const [activePopover, setActivePopover] = useState<CardPopover>(null)
  const [toast, setToast] = useState('')
  const [checklistCreateCardId, setChecklistCreateCardId] = useState<string | null>(null)
  const [attachmentsOpenCardId, setAttachmentsOpenCardId] = useState<string | null>(null)
  const [sectionJump, setSectionJump] = useState<{ id: string } | null>(null)
  const contentRef = useRef<HTMLElement>(null)
  const coverAnchorRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const archiveState = useArchiveState(board.id)
  const archivedCard = archiveState.data?.cards.find(item => item.id === card.id)
  const archived = Boolean(archivedCard || card.isArchived)
  const role = normalizeBoardRole(board.role)
  const canView = canBoard(role, 'board:view')
  const canUpdate = !archived && canBoard(role, 'card:update')
  const canCopy = !archived && canView
  const openCopy = canCopy ? () => setCopyCardId(card.id) : undefined
  const listTitle = board.lists.find(list => list.cards.some(item => item.id === card.id))?.title ?? archivedCard?.listTitle ?? ''
  const activityCache = useBoardViewCache()?.activities
  const refreshActivities = () => {
    activityCache?.read(card.id)?.data.invalidate()
    setActivityRevision(value => value + 1)
  }
  const previousRole = useRef(board.role)
  useLayoutEffect(() => {
    if (previousRole.current === board.role) return
    previousRole.current = board.role
    setActivePopover(null)
    setChecklistCreateCardId(null)
    setAttachmentsOpenCardId(null)
    setSectionJump(null)
    setCopyCardId(null)
  }, [board.role])
  useLayoutEffect(() => {
    const content = contentRef.current
    const target = sectionJump && content?.querySelector<HTMLElement>(`#${sectionJump.id}`)
    if (!content || !target) return
    const panel = content.closest<HTMLElement>('.flow-modal__panel')
    const scroller = window.getComputedStyle(content).overflowY === 'auto' ? content : panel
    if (!scroller) return
    const header = scroller === panel ? panel?.querySelector('.card-detail-header') : null
    const top = scroller.scrollTop + target.getBoundingClientRect().top
      - scroller.getBoundingClientRect().top - (header?.getBoundingClientRect().height ?? 0)
    scroller.scrollTo?.({ top, behavior: 'smooth' })
  }, [sectionJump])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])

  const setPopoverOpen = (popover: Exclude<CardPopover, null>) => (open: boolean) => setActivePopover(open ? popover : null)

  return <Modal title={`Chi tiết thẻ: ${card.title}`} onClose={onClose} className="flow-modal--card" hideHeader
    initialFocusRef={closeButtonRef}>
    {(card.coverAttachment || card.coverColor) && (
      <div className="relative -mx-5 -mt-5 mb-4 shrink-0 overflow-hidden rounded-t-[0.75rem] bg-[var(--clr-surface-badge)]">
        <CardCover boardId={board.id} card={card} variant="banner" />
        {canView && <button
          type="button"
          aria-label="Thay đổi ảnh bìa"
          onClick={() => setActivePopover(value => value === 'cover' ? null : 'cover')}
          className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-md bg-black/60 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition hover:bg-black/80"
        >
          <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
          Ảnh bìa
        </button>}
      </div>
    )}
    <CardHeader key={board.role} board={board} card={card} listTitle={listTitle} archived={archived} onClose={onClose}
      onSaved={refreshActivities} onCopy={openCopy} onError={setToast} closeButtonRef={closeButtonRef} />
    <div className="card-detail-layout flex flex-col gap-6 md:flex-row">
      <CardSidebar coverAnchorRef={coverAnchorRef} coverOpen={activePopover === 'cover'} coverAvailable={canView} onFocusSection={section => {
          if (section === 'members' || section === 'labels' || section === 'dueDate') { setActivePopover(section); return }
          if (section === 'attachments') {
            setActivePopover(null)
            setAttachmentsOpenCardId(card.id)
            setSectionJump({ id: 'card-attachments' })
            return
          }
          if (section === 'cover') {
            if (!canView) return
            setActivePopover(value => value === 'cover' ? null : 'cover')
            return
          }
          if (canUpdate) setChecklistCreateCardId(card.id)
          setSectionJump({ id: 'card-checklists' })
        }} />
      <main ref={contentRef} className="card-detail-column min-w-0 flex-1 space-y-6">
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
          <CardMembers key={`${board.id}:${card.id}:${board.role}`} board={board} card={card}
            open={activePopover === 'members'} onOpenChange={setPopoverOpen('members')} onError={setToast} />
          <CardLabels key={`labels:${board.role}`} board={board} card={card}
            open={activePopover === 'labels'} onOpenChange={setPopoverOpen('labels')} onError={setToast} />
          <CardDueDate key={`dueDate:${board.role}`} board={board} card={card} onSaved={refreshActivities} onError={setToast}
            open={activePopover === 'dueDate'} onOpenChange={setPopoverOpen('dueDate')} />
        </div>
        <section aria-label="Mô tả" className="space-y-3">
          <h3 className="font-semibold">Mô tả</h3>
          <CardDescriptionEditor key={`${card.id}:${String(card.description)}:${board.role}`} board={board} card={card} onError={setToast} />
        </section>
        <section id="card-checklists" aria-label="Danh sách kiểm tra" className="space-y-3">
          <CardChecklists board={board} card={card} readOnly={!canUpdate} createFormOpen={checklistCreateCardId === card.id}
            onCreateFormClose={() => setChecklistCreateCardId(null)} />
        </section>
        <CardAttachments board={board} card={card} onSaved={refreshActivities} open={attachmentsOpenCardId === card.id}
          showUpload={attachmentsOpenCardId === card.id}
          onOpenChange={open => setAttachmentsOpenCardId(open ? card.id : null)}
          onCoverUploadOpen={() => { setAttachmentsOpenCardId(null); setSectionJump({ id: 'card-attachments' }) }}
          coverPickerOpen={activePopover === 'cover'} coverAnchorRef={coverAnchorRef}
          onCoverPickerClose={() => setActivePopover(null)} />
      </main>
      <CardActivity board={board} card={card} activityRevision={activityRevision}>{children}</CardActivity>
    </div>
    {canCopy && copyCardId === card.id && <CardCopyDialog key={card.id} board={board} card={card} onClose={() => setCopyCardId(null)}
      onCopied={destination => { setCopyCardId(null); setToast(`Đã sao chép thẻ tới ${destination}.`) }} />}
    {toast && <div role="alert" aria-live="assertive"
      className="absolute right-14 top-3 z-[60] max-w-[min(22rem,calc(100%-5rem))] rounded-lg border px-3 py-2 text-sm shadow-lg"
      style={{ backgroundColor: 'var(--clr-surface-card)', borderColor: 'var(--clr-border-subtle)' }}>
      {toast}
      <button type="button" className="ml-2 rounded p-1 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)]"
        aria-label="Đóng thông báo" onClick={() => setToast('')}>×</button>
    </div>}
  </Modal>
}
