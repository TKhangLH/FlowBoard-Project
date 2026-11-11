import { useEffect, useRef, type ComponentProps } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import type { DatesSetArg } from '@fullcalendar/core'
import { useCalendarCards } from './useCalendarCards'
import { UnscheduledSidebar } from './UnscheduledSidebar'
import './calendar.css'

type FullCalendarProps = ComponentProps<typeof FullCalendar>
type EventDropArg = Parameters<NonNullable<FullCalendarProps['eventDrop']>>[0]
type DropArg = Parameters<NonNullable<FullCalendarProps['drop']>>[0]

export interface CalendarViewProps {
  boardId: string
}

export function CalendarView({ boardId }: CalendarViewProps) {
  // Remount cleanly when boardId changes
  return <CalendarSession key={boardId} boardId={boardId} />
}

function CalendarSession({ boardId }: { boardId: string }) {
  const {
    events,
    unscheduledCards,
    loading,
    error,
    canEdit,
    loadRange,
    rescheduleCard,
    unscheduleCard,
  } = useCalendarCards(boardId)

  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])

  const handleDatesSet = (dateInfo: DatesSetArg) => {
    void loadRange(dateInfo.start, dateInfo.end)
  }

  const handleEventDrop = async (info: EventDropArg) => {
    if (!info.event.start) return

    const result = await rescheduleCard(info.event.id, info.event.start)
    if (!result.success) {
      info.revert()
    }
  }

  const handleExternalDrop = async (info: DropArg) => {
    const cardId = info.draggedEl.getAttribute('data-card-id')
    if (!cardId || !info.date) return

    const card = unscheduledCards.find(c => c.id === cardId)
    await rescheduleCard(cardId, info.date, card)
  }

  return (
    <section aria-label="Calendar View" aria-busy={loading} className="calendar-container">
      {/* Alert and Status Banners */}
      {loading && (
        <p role="status" className="text-sm text-[var(--clr-text-muted)] animate-pulse">
          Đang tải dữ liệu lịch…
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="p-3 rounded border border-red-500/30 bg-red-500/10 text-red-400 text-sm"
        >
          {error}
        </div>
      )}

      <div className="calendar-layout">
        {/* Main Calendar Grid */}
        <div
          role="region"
          aria-label="Chế độ xem Lịch"
          className="calendar-main"
        >
          <FullCalendar
            plugins={[dayGridPlugin, interactionPlugin]}
            initialView="dayGridMonth"
            headerToolbar={{
              left: 'prev,next today',
              center: 'title',
              right: 'dayGridMonth,dayGridWeek',
            }}
            editable={canEdit}
            droppable={canEdit}
            dayMaxEvents={3}
            events={events}
            datesSet={handleDatesSet}
            eventDrop={handleEventDrop}
            drop={handleExternalDrop}
            height="auto"
            eventDidMount={(info) => {
              if (canEdit) {
                info.el.setAttribute('draggable', 'true')
                info.el.addEventListener('dragstart', (e: DragEvent) => {
                  e.dataTransfer?.setData('text/plain', info.event.id)
                  e.dataTransfer?.setData('card-id', info.event.id)
                })
              }
            }}
          />
        </div>

        {/* Unscheduled Cards Sidebar */}
        <UnscheduledSidebar
          cards={unscheduledCards}
          canEdit={canEdit}
          onUnscheduleCard={unscheduleCard}
        />
      </div>
    </section>
  )
}
