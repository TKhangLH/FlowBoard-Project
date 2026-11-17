import { Clock } from 'lucide-react'
import { formatDueDate } from './dueDate'

export function DueDateBadge({
  value,
  overdue,
  isDone = false,
}: {
  value: string | null | undefined
  overdue: boolean
  isDone?: boolean
}) {
  const formatted = formatDueDate(value)
  if (!formatted) return null

  // Calculate status: overdue (red), upcoming (yellow), done (green), normal (gray)
  let status = 'normal'
  if (isDone) {
    status = 'done'
  } else if (overdue) {
    status = 'overdue'
  } else if (value) {
    const diff = Date.parse(value) - Date.now()
    if (diff > 0 && diff <= 24 * 3600 * 1000) {
      status = 'upcoming'
    }
  }

  return (
    <span
      data-due-date={value}
      data-overdue={overdue}
      data-due-status={status}
      className="due-date-badge inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium"
    >
      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
      <time dateTime={value!}>{formatted}</time>
      {overdue && <span> · Quá hạn</span>}
    </span>
  )
}
