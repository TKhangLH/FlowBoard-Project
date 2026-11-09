import { useId, useState, type ReactNode } from 'react'
import { TableView } from './TableView'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'

export type ViewMode = 'kanban' | 'table' | 'list' | 'calendar'

interface ViewOption {
  id: ViewMode
  label: string
}

const VIEW_OPTIONS: readonly ViewOption[] = [
  { id: 'kanban', label: 'Kanban' },
  { id: 'table', label: 'Table View' },
  { id: 'list', label: 'List View' },
  { id: 'calendar', label: 'Calendar View' },
] as const

/** Integration: KanbanBoardSession supplies the open Board's id and Kanban body. */
export function BoardViews({ boardId, children }: { boardId: string; children: ReactNode }) {
  const [view, setView] = useState<ViewMode>('kanban')
  const baseId = useId()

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
      <div role="tablist" aria-label="Chế độ xem Board" className="mb-4 flex flex-wrap gap-2">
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
              className="label-button"
              onClick={() => setView(option.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
            >
              {option.label}
            </button>
          )
        })}
      </div>

      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-${view}`}>
        {view === 'kanban' && children}
        {view === 'table' && <TableView boardId={boardId} />}
        {view === 'list' && (
          <div
            role="region"
            aria-label="Chế độ xem Danh sách"
            className="p-4 rounded border border-[var(--clr-border-medium)] bg-[var(--clr-surface-card)] text-[var(--clr-text-muted)] text-sm"
          >
            Chế độ xem Danh sách (List View) đang được phát triển...
          </div>
        )}
        {view === 'calendar' && (
          <div
            role="region"
            aria-label="Chế độ xem Lịch"
            className="p-4 rounded border border-[var(--clr-border-medium)] bg-[var(--clr-surface-card)] text-[var(--clr-text)]"
          >
            <FullCalendar
              plugins={[dayGridPlugin, interactionPlugin]}
              initialView="dayGridMonth"
              headerToolbar={{
                left: 'prev,next today',
                center: 'title',
                right: 'dayGridMonth,dayGridWeek',
              }}
              events={[]}
              editable={true}
              height="auto"
            />
          </div>
        )}
      </div>
    </>
  )
}
