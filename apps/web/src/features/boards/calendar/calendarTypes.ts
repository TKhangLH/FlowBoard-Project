import type { EventInput } from '@fullcalendar/core'
import type { TableCard } from '../table/tableApi'

export type CalendarCard = TableCard

export interface CalendarRange {
  start: string
  end: string
}

export interface CalendarQueryOptions {
  start?: string
  end?: string
  offset?: number
  limit?: number
  dueDateFilter?: 'no_due_date' | 'has_due_date' | 'overdue' | 'upcoming'
}

export interface CalendarEventData extends EventInput {
  id: string
  title: string
  start: string
  allDay: boolean
  extendedProps: {
    card: CalendarCard
  }
}
