import { useContext, useEffect, useRef, useState, type ComponentProps } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import type { DatesSetArg } from '@fullcalendar/core'
import { useCalendarCards } from './useCalendarCards'
import { UnscheduledSidebar } from './UnscheduledSidebar'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { useBoardStore } from '../stores/useBoardStore'
import type { BoardCardItem } from '../types/board.types'
import './calendar.css'

type FullCalendarProps = ComponentProps<typeof FullCalendar>
type EventDropArg = Parameters<NonNullable<FullCalendarProps['eventDrop']>>[0]
type DropArg = Parameters<NonNullable<FullCalendarProps['drop']>>[0]
type EventClickArg = Parameters<NonNullable<FullCalendarProps['eventClick']>>[0]

export interface CalendarViewProps {
  boardId: string
  onCardClick?: (cardId: string) => void
}

export function CalendarView({ boardId, onCardClick }: CalendarViewProps) {
  // Remount cleanly when boardId changes
  return <CalendarSession key={boardId} boardId={boardId} onCardClick={onCardClick} />
}

function CalendarSession({ boardId, onCardClick }: CalendarViewProps) {
  const {
    events,
    unscheduledCards,
    loading,
    error,
    canEdit,
    loadRange,
    retry,
    rescheduleCard,
    unscheduleCard,
  } = useCalendarCards(boardId)

  const calendarRef = useRef<FullCalendar>(null)
  const [selectedCard, setSelectedCard] = useState<BoardCardItem | null>(null)
  const board = useBoardStore(state => state.getBoardById(boardId))
  const { openCard } = useContext(CardDetailsContext)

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

  const handleEventClick = (info: EventClickArg) => {
    const cardId = info.event.id
    if (onCardClick) {
      onCardClick(cardId)
      return
    }
    if (openCard) {
      openCard(cardId)
    }
    const foundCard = board?.lists.flatMap(l => l.cards).find(c => c.id === cardId)
    if (foundCard) {
      setSelectedCard(foundCard)
    }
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
          className="p-3 rounded border border-red-500/30 bg-red-500/10 text-red-400 text-sm flex items-center justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            className="label-button text-xs ml-3"
            onClick={retry}
          >
            Thử lại
          </button>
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
            ref={calendarRef}
            plugins={[dayGridPlugin, interactionPlugin]}
            initialView="dayGridMonth"
            headerToolbar={{
              left: 'prev,next today',
              center: 'title',
              right: 'dayGridMonth,dayGridWeek,dayGridDay',
            }}
            editable={canEdit}
            droppable={canEdit}
            dayMaxEvents={3}
            events={events}
            datesSet={handleDatesSet}
            eventDrop={handleEventDrop}
            drop={handleExternalDrop}
            eventClick={handleEventClick}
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

      {/* Card Details Modal when clicked */}
      {selectedCard && board && (
        <CardDetailsModal
          board={board}
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
        />
      )}
    </section>
  )
}
