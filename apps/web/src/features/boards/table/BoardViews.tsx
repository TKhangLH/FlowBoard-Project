import { useId, useState, type ReactNode } from 'react'
import { TableView } from './TableView'

/** Integration: KanbanBoardSession supplies the open Board's id and Kanban body. */
export function BoardViews({ boardId, children }: { boardId: string; children: ReactNode }) {
  const [view, setView] = useState<'kanban' | 'table'>('kanban')
  const id = useId()
  return <>
    <div role="tablist" aria-label="Chế độ xem Board" className="mb-4 flex gap-2">
      {(['kanban', 'table'] as const).map(mode => <button key={mode} type="button" role="tab"
        id={`${id}-${mode}`} aria-controls={`${id}-panel`} aria-selected={view === mode} tabIndex={view === mode ? 0 : -1}
        className="label-button" onClick={() => setView(mode)} onKeyDown={event => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            event.preventDefault()
            const next = event.key === 'Home' ? 'kanban' : event.key === 'End' ? 'table' : mode === 'kanban' ? 'table' : 'kanban'
            setView(next)
            document.getElementById(`${id}-${next}`)?.focus()
          }
        }}>{mode === 'kanban' ? 'Kanban' : 'Table View'}</button>)}
    </div>
    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${view}`}>
      {view === 'table' ? <TableView boardId={boardId} /> : children}
    </div>
  </>
}
