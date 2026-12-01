import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import type { DatesSetArg } from '@fullcalendar/core'
import viLocale from '@fullcalendar/core/locales/vi'
import { useCalendarCards } from './useCalendarCards'
import { UnscheduledSidebar } from './UnscheduledSidebar'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { RescheduleConfirmModal } from './RescheduleConfirmModal'
import { isPastDate } from './calendarUtils'
import { useBoardStore } from '../stores/useBoardStore'
import { apiSessionRevision, subscribeApiSession } from '../../auth/apiSession'
import './calendar.css'

type FullCalendarProps = ComponentProps<typeof FullCalendar>
type EventDropArg = Parameters<NonNullable<FullCalendarProps['eventDrop']>>[0]
type DropArg = Parameters<NonNullable<FullCalendarProps['drop']>>[0]
type EventClickArg = Parameters<NonNullable<FullCalendarProps['eventClick']>>[0]

// FullCalendar rebuilds its date environment when the locales array changes.
// A fresh array on every loading/events render retriggers datesSet and fetches.
const CALENDAR_PLUGINS = [dayGridPlugin, interactionPlugin]
const CALENDAR_LOCALES = [viLocale]

export interface CalendarViewProps {
  boardId: string
  onCardClick?: (cardId: string) => void
}

export function CalendarView({ boardId, onCardClick }: CalendarViewProps) {
  // Remount cleanly when boardId changes
  const session = useSyncExternalStore(subscribeApiSession, apiSessionRevision, apiSessionRevision)
  return <CalendarSession key={JSON.stringify([boardId, session])} boardId={boardId} onCardClick={onCardClick} />
}

function CalendarSession({ boardId, onCardClick }: CalendarViewProps) {
  const {
    events,
    unscheduledCards,
    loading,
    error,
    lastReschedule,
    canEdit,
    loadRange,
    retry,
    rescheduleCard,
    undoReschedule,
    clearLastReschedule,
    unscheduleCard,
  } = useCalendarCards(boardId)

  const calendarRef = useRef<FullCalendar>(null)
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null)
  const [pendingPastDateDrop, setPendingPastDateDrop] = useState<{
    cardId: string
    cardTitle: string
    targetDate: Date
    revert: () => void
  } | null>(null)

  const board = useBoardStore(state => state.getBoardById(boardId))
  const selectedCard = board?.lists.flatMap(list => list.cards).find(card => card.id === selectedCardId)
  const { board: detailsBoard, openCard } = useContext(CardDetailsContext)

  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])

  // Auto-dismiss undo toast after 5 seconds
  useEffect(() => {
    if (!lastReschedule) return
    const timer = setTimeout(() => {
      clearLastReschedule()
    }, 5000)
    return () => clearTimeout(timer)
  }, [lastReschedule, clearLastReschedule])

  const handleDatesSet = useCallback((dateInfo: DatesSetArg) => {
    void loadRange(dateInfo.start, dateInfo.end)
  }, [loadRange])

  const handleEventDrop = async (info: EventDropArg) => {
    if (!info.event.start) return

    const targetDate = info.event.start
    const cardId = info.event.id
    const cardTitle = info.event.title

    // Edge Case: Kéo vào ngày quá khứ -> mở Modal xác nhận
    if (isPastDate(targetDate)) {
      setPendingPastDateDrop({
        cardId,
        cardTitle,
        targetDate,
        revert: info.revert,
      })
      return
    }

    const result = await rescheduleCard(cardId, targetDate)
    if (!result.success) {
      info.revert()
    }
  }

  const handleConfirmPastDate = async () => {
    if (!pendingPastDateDrop) return
    const { cardId, targetDate, revert } = pendingPastDateDrop
    setPendingPastDateDrop(null)

    const result = await rescheduleCard(cardId, targetDate)
    if (!result.success) {
      revert()
    }
  }

  const handleCancelPastDate = () => {
    if (pendingPastDateDrop) {
      pendingPastDateDrop.revert()
      setPendingPastDateDrop(null)
    }
  }

  const handleExternalDrop = async (info: DropArg) => {
    const cardId = info.draggedEl.getAttribute('data-card-id')
    if (!cardId || !info.date) return

    const card = unscheduledCards.find(c => c.id === cardId)
    await rescheduleCard(cardId, info.date, card)
  }

  const openCardDetails = (cardId: string) => {
    if (onCardClick) {
      onCardClick(cardId)
      return
    }
    // The Board owner already renders its dialog. The default context opener
    // is a no-op, so keep the local fallback for standalone Calendar usage.
    if (detailsBoard?.id === boardId) {
      openCard(cardId)
      return
    }
    const foundCard = board?.lists.flatMap(l => l.cards).find(c => c.id === cardId)
    if (foundCard) {
      setSelectedCardId(foundCard.id)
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
            plugins={CALENDAR_PLUGINS}
            initialView="dayGridMonth"
            locale="vi"
            locales={CALENDAR_LOCALES}
            firstDay={1}
            eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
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
            eventClick={(info: EventClickArg) => openCardDetails(info.event.id)}
            height="auto"
            eventDidMount={(info) => {
              const assignees = (info.event.extendedProps.assignees as { fullName: string }[] | undefined) ?? []
              const names = assignees.map(person => person.fullName).filter(Boolean)
              const listTitle = String(info.event.extendedProps.listTitle ?? '')
              info.el.title = `${info.event.title}${listTitle ? ` · ${listTitle}` : ''}${names.length ? ` · ${names.join(', ')}` : ''}`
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
          onOpenCard={openCardDetails}
        />
      </div>

      {/* Card Details Modal when clicked */}
      {selectedCard && board && (
        <CardDetailsModal
          board={board}
          card={selectedCard}
          onClose={() => setSelectedCardId(null)}
        />
      )}

      {/* Past-Date Confirmation Modal (Edge Case) */}
      {pendingPastDateDrop && (
        <RescheduleConfirmModal
          cardTitle={pendingPastDateDrop.cardTitle}
          targetDateIso={pendingPastDateDrop.targetDate.toISOString()}
          onConfirm={handleConfirmPastDate}
          onCancel={handleCancelPastDate}
        />
      )}

      {/* Undo Toast Notification */}
      {lastReschedule && (
        <div
          role="status"
          aria-live="polite"
          className="undo-toast"
        >
          <span>
            Đã dời hạn chót thẻ <strong>"{lastReschedule.cardTitle}"</strong>.
          </span>
          <button
            type="button"
            className="font-semibold underline underline-offset-2 ml-2 cursor-pointer"
            style={{ color: 'var(--clr-link)' }}
            onClick={() => void undoReschedule()}
          >
            Hoàn tác
          </button>
          <button
            type="button"
            className="text-gray-400 hover:text-gray-200 ml-1 text-xs cursor-pointer"
            aria-label="Đóng thông báo"
            onClick={clearLastReschedule}
          >
            ✕
          </button>
        </div>
      )}
    </section>
  )
}
