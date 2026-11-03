import { formatDueDate } from './dueDate'

export function DueDateBadge({ value, overdue }: { value: string | null | undefined; overdue: boolean }) {
  const formatted = formatDueDate(value)
  if (!formatted) return null
  return <span data-due-date={value} data-overdue={overdue} className="inline-flex flex-wrap items-center gap-1 rounded px-2 py-1 text-xs font-semibold"
    style={{ backgroundColor: overdue ? '#fee2e2' : 'var(--clr-surface-badge)', color: overdue ? '#991b1b' : 'var(--clr-text)' }}>
    <time dateTime={value!}>{formatted}</time>{overdue && <span> · Quá hạn</span>}
  </span>
}
