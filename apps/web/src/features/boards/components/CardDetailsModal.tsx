import { useEffect, useState } from 'react'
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

type CardPopover = 'members' | 'labels' | 'dueDate' | null

export function CardDetailsModal({ board, card, onClose, children }: {
  board: Board; card: BoardCardItem; onClose: () => void; children?: ReactNode
}) {
  const [activityRevision, setActivityRevision] = useState(0)
  const [activePopover, setActivePopover] = useState<CardPopover>(null)
  const [toast, setToast] = useState('')
  const [checklistCreateCardId, setChecklistCreateCardId] = useState<string | null>(null)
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

  return <Modal title={`Chi tiết thẻ: ${card.title}`} onClose={onClose} className="flow-modal--card" hideHeader>
    <CardHeader board={board} card={card} listTitle={listTitle} archived={archived} onClose={onClose} onSaved={refreshActivities} />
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
          {card.description === undefined
            ? <>
                <p role="status">Chưa có dữ liệu mô tả cho thẻ này.</p>
                <button type="button" disabled title="Sắp có" aria-label="Thêm mô tả chi tiết hơn"
                  className="w-full rounded-lg bg-[var(--clr-surface-badge)] px-3 py-3 text-left text-sm text-[var(--clr-text-muted)] disabled:cursor-not-allowed">
                  Thêm mô tả chi tiết hơn...
                </button>
              </>
            : <CardDescription description={card.description ?? ''} />}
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
