import { AddCardToView } from '../components/AddCardToView'
import { lazy, Suspense, useEffect, useId, type ReactNode } from 'react'
import { isMockMode } from '../../../dataMode'
import { TableView } from './TableView'
import { ListView } from '../list/ListView'
import { useViewPreferenceStore } from '../stores/useViewPreferenceStore'
import { useBoardStore } from '../stores/useBoardStore'
import { syncBoardAssigneeAvatarUrls } from '../assignees/assigneeData'
import { getTableCards } from './tableApi'
import { BoardViewCacheProvider } from '../BoardViewCache'
import { useBoardViewCache } from '../boardViewCacheState'

const CalendarView = lazy(() => import('../calendar/CalendarView').then(module => ({ default: module.CalendarView })))

export type ViewMode = 'kanban' | 'table' | 'list' | 'calendar'

interface ViewOption {
  id: ViewMode
  label: string
}

const VIEW_OPTIONS: readonly ViewOption[] = [
  { id: 'kanban', label: 'Bảng' },
  { id: 'table', label: 'Bảng dữ liệu' },
  { id: 'list', label: 'Danh sách' },
  { id: 'calendar', label: 'Lịch' },
] as const

/** Integration: KanbanBoardSession supplies the open Board's id and Kanban body. */
interface BoardViewsProps {
  boardId: string
  children: ReactNode
  avatarsFromCatalog?: boolean
}

export function BoardViews(props: BoardViewsProps) {
  const cache = useBoardViewCache()
  if (cache) return <BoardViewTabs {...props} />
  return <BoardViewCacheProvider><BoardViewTabs {...props} /></BoardViewCacheProvider>
}

function BoardViewTabs({ boardId, children, avatarsFromCatalog }: BoardViewsProps) {
  const view = useViewPreferenceStore((state) => state.getPreference(boardId).viewMode)
  const setViewMode = useViewPreferenceStore((state) => state.setViewMode)
  const setView = (mode: ViewMode) => setViewMode(boardId, mode)
  const baseId = useId()

  useEffect(() => {
    if (avatarsFromCatalog || isMockMode()) return
    const board = useBoardStore.getState().getBoardById(boardId)
    if (!board?.lists.some(list => list.cards.some(card => card.assignees?.length))) return

    let active = true
    void (async () => {
      let offset = 0
      let nextOffset: number | null = 0
      const avatars: { id: string; avatarUrl?: string | null }[] = []
      while (nextOffset !== null) {
        const page = await getTableCards(boardId, offset)
        for (const card of page.cards) {
          for (const assignee of card.assignees) {
            avatars.push({ id: assignee.userId, avatarUrl: assignee.avatarUrl })
          }
        }
        nextOffset = page.nextOffset
        if (nextOffset !== null) offset = nextOffset
      }
      if (active) syncBoardAssigneeAvatarUrls(boardId, avatars)
    })().catch(() => {
      // The board can still render cached initials when member lookup is unavailable.
    })
    return () => { active = false }
  }, [boardId, avatarsFromCatalog])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return

    event.preventDefault()
    let nextIndex = currentIndex

    if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = VIEW_OPTIONS.length - 1
    } else if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % VIEW_OPTIONS.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + VIEW_OPTIONS.length) % VIEW_OPTIONS.length
    }

    const nextMode = VIEW_OPTIONS[nextIndex].id
    setView(nextMode)
    document.getElementById(`${baseId}-${nextMode}`)?.focus()
  }

  return (
    <>
      <div role="tablist" aria-label="Chế độ xem Board" className="sticky top-[7.5rem] z-20 mb-4 flex flex-wrap gap-1 border-b border-[var(--clr-border)] bg-[var(--clr-surface-header-solid)] px-4">
        {VIEW_OPTIONS.map((option, index) => {
          const isSelected = view === option.id
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              id={`${baseId}-${option.id}`}
              aria-controls={`${baseId}-panel`}
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${isSelected ? 'border-indigo-500 text-[var(--clr-text)]' : 'border-transparent text-[var(--clr-text-muted)] hover:text-[var(--clr-text)]'}`}
              onClick={() => setView(option.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
            >
              {option.label}
            </button>
          )
        })}
      </div>

      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-${view}`}>
        {view !== 'kanban' && <AddCardToView key={view} boardId={boardId} allowDueDate={view === 'calendar'} />}
        {view === 'kanban' && children}
        {view === 'table' && <TableView boardId={boardId} />}
        {view === 'list' && <ListView boardId={boardId} />}
        {view === 'calendar' && <Suspense fallback={
          <div role="status" className="rounded-xl border border-[var(--clr-border)] p-4">
            <span className="sr-only">Đang tải lịch…</span>
            <div aria-hidden="true" className="grid grid-cols-7 gap-2 motion-safe:animate-pulse">
              {Array.from({ length: 28 }, (_, index) => <div key={index} className="h-12 rounded bg-[var(--clr-surface-card)]" />)}
            </div>
          </div>
        }>
          <CalendarView boardId={boardId} />
        </Suspense>}
      </div>
    </>
  )
}
