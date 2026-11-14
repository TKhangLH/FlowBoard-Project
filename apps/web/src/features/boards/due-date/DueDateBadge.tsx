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
  let statusStyle = 'bg-slate-700/40 text-slate-300 border-slate-600/30'
  if (isDone) {
    statusStyle = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
  } else if (overdue) {
    statusStyle = 'bg-rose-500/15 text-rose-300 border-rose-500/30'
  } else if (value) {
    const diff = Date.parse(value) - Date.now()
    if (diff > 0 && diff <= 48 * 3600 * 1000) {
      statusStyle = 'bg-amber-500/15 text-amber-300 border-amber-500/30'
    }
  }

  return (
    <span
      data-due-date={value}
      data-overdue={overdue}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border ${statusStyle}`}
    >
      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
      <time dateTime={value!}>{formatted}</time>
      {overdue && <span> · Quá hạn</span>}
    </span>
  )
}
