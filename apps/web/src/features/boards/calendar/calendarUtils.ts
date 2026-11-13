import type { EventInput } from '@fullcalendar/core'
import type { CalendarCard } from './calendarTypes'
import { LABEL_COLORS } from '../labels/labelData'

/**
 * Formats a Date object into an ISO 8601 string with local timezone offset,
 * e.g., "2026-11-01T00:00:00+07:00".
 * Required by backend validation: z.iso.datetime({ offset: true }).
 */
export function formatLocalIsoWithOffset(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const year = date.getFullYear()
  const month = pad(date.getMonth() + 1)
  const day = pad(date.getDate())
  const hours = pad(date.getHours())
  const minutes = pad(date.getMinutes())
  const seconds = pad(date.getSeconds())

  const offsetMin = -date.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const absOffsetMin = Math.abs(offsetMin)
  const tzHours = pad(Math.floor(absOffsetMin / 60))
  const tzMin = pad(absOffsetMin % 60)

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${tzHours}:${tzMin}`
}

/**
 * Calculates a new ISO timestamp when moving a card to a target Date.
 * Preserves the previous local hour/minute if present; otherwise defaults to 09:00:00 local time.
 */
export function calculateRescheduledDueDate(oldIso: string | null | undefined, targetDate: Date): string {
  const target = new Date(targetDate)

  if (oldIso) {
    const old = new Date(oldIso)
    if (!isNaN(old.getTime())) {
      target.setHours(old.getHours(), old.getMinutes(), old.getSeconds(), 0)
      return target.toISOString()
    }
  }

  // Default to 09:00 local time for new dates dragged without prior time
  target.setHours(9, 0, 0, 0)
  return target.toISOString()
}

/**
 * Converts a FlowBoard TableCard/CalendarCard to a FullCalendar EventInput.
 */
export function mapCardToCalendarEvent(card: CalendarCard): EventInput {
  if (!card.dueDate) {
    return {
      id: card.id,
      title: card.title,
      start: undefined,
    }
  }

  const primaryLabel = card.labels?.[0]
  const palette = primaryLabel && Object.hasOwn(LABEL_COLORS, primaryLabel.color)
    ? LABEL_COLORS[primaryLabel.color as keyof typeof LABEL_COLORS]
    : null

  return {
    id: card.id,
    title: card.title,
    start: card.dueDate,
    allDay: card.dueDate.includes('T00:00:00') || card.dueDate.includes('T00:00:00.000Z'),
    backgroundColor: palette?.background ?? 'var(--clr-primary, #3b82f6)',
    borderColor: palette?.text ?? 'var(--clr-primary, #2563eb)',
    textColor: palette?.text ?? '#ffffff',
    extendedProps: {
      card,
      listTitle: card.listTitle,
      assignees: card.assignees,
      labels: card.labels,
    },
  }
}

/**
 * Checks whether a given Date is strictly before today (based on local midnight 00:00:00).
 * Used for detecting the past-date drag-and-drop edge case.
 */
export function isPastDate(targetDate: Date): boolean {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const target = new Date(targetDate)
  target.setHours(0, 0, 0, 0)

  return target.getTime() < today.getTime()
}
