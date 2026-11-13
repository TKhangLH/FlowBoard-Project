import { useCallback, useEffect, useRef, useState } from 'react'
import type { EventInput } from '@fullcalendar/core'
import { ApiError } from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { canEditDueDate } from '../due-date/dueDate'
import { dueDateApi } from '../due-date/dueDateApi'
import { fetchAllCalendarCards, fetchUnscheduledCards } from './calendarApi'
import type { CalendarCard } from './calendarTypes'
import { useArchiveState } from '../archive/archiveStore'
import {
  calculateRescheduledDueDate,
  formatLocalIsoWithOffset,
  mapCardToCalendarEvent,
} from './calendarUtils'

export interface LastRescheduleInfo {
  cardId: string
  previousDueDate: string | null
  newDueDate: string
  cardTitle: string
}

export function useCalendarCards(boardId: string) {
  const [events, setEvents] = useState<EventInput[]>([])
  const [unscheduledCards, setUnscheduledCards] = useState<CalendarCard[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastReschedule, setLastReschedule] = useState<LastRescheduleInfo | null>(null)

  const abortControllerRef = useRef<AbortController | null>(null)
  const currentRangeRef = useRef<{ start: string; end: string } | null>(null)
  const lastRangeRef = useRef<{ start: Date; end: Date } | null>(null)
  const archiveRevision = useArchiveState(boardId).revision
  const previousArchiveRevision = useRef(archiveRevision)

  const board = useBoardStore(state => state.getBoardById(boardId))
  const canEdit = board ? canEditDueDate(board) : false

  /**
   * Synchronizes updated due date with useBoardStore so Kanban and Modal views stay in sync.
   */
  const syncWithBoardStore = useCallback(
    (cardId: string, newDueDate: string | null) => {
      useBoardStore.setState(state => ({
        boards: state.boards.map(b =>
          b.id === boardId
            ? {
                ...b,
                lists: b.lists.map(list => ({
                  ...list,
                  cards: list.cards.map(card =>
                    card.id === cardId
                      ? { ...card, dueDate: newDueDate, dueDateUnsaved: false }
                      : card,
                  ),
                })),
              }
            : b,
        ),
      }))
    },
    [boardId],
  )

  /**
   * Loads all cards within [start, end) and unscheduled cards for the board.
   * Cancels any ongoing fetch if dates change rapidly.
   */
  const loadRange = useCallback(
    async (start: Date, end: Date) => {
      lastRangeRef.current = { start, end }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      const controller = new AbortController()
      abortControllerRef.current = controller

      const startIso = formatLocalIsoWithOffset(start)
      const endIso = formatLocalIsoWithOffset(end)
      currentRangeRef.current = { start: startIso, end: endIso }

      setLoading(true)
      setError(null)

      try {
        const [cards, unscheduled] = await Promise.all([
          fetchAllCalendarCards(boardId, startIso, endIso, controller.signal),
          fetchUnscheduledCards(boardId, controller.signal),
        ])

        if (controller.signal.aborted) return

        const mappedEvents = cards.map(mapCardToCalendarEvent)
        setEvents(mappedEvents)
        setUnscheduledCards(unscheduled)
      } catch (err: unknown) {
        if (controller.signal.aborted) return
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        const message =
          err instanceof ApiError
            ? err.message
            : 'Đã xảy ra lỗi khi tải dữ liệu lịch. Vui lòng thử lại sau.'
        setError(message)
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    },
    [boardId],
  )

  /**
   * Updates a card's due date to a target Date.
   * Calls dueDateApi.update() and handles optimistic UI update / error rollback.
   */
  const rescheduleCard = useCallback(
    async (
      cardId: string,
      targetDate: Date,
      existingCard?: CalendarCard,
    ): Promise<{ success: boolean; previousDueDate?: string | null; error?: string }> => {
      if (!canEdit) {
        const message = 'Bạn không có quyền thay đổi hạn chót.'
        setError(message)
        return { success: false, error: message }
      }

      setError(null)
      const boardCard = useBoardStore
        .getState()
        .getBoardById(boardId)
        ?.lists.flatMap(l => l.cards)
        .find(c => c.id === cardId)
      const oldDueDate =
        existingCard?.dueDate ??
        (events.find(e => e.id === cardId)?.start as string | undefined) ??
        (boardCard?.dueDate ?? null)

      const newDueDateIso = calculateRescheduledDueDate(oldDueDate, targetDate)

      try {
        const updatedDto = await dueDateApi.update(cardId, newDueDateIso)

        // Sync with BoardStore
        syncWithBoardStore(cardId, updatedDto.dueDate)

        // If card was in unscheduled list, move it to calendar events
        setUnscheduledCards(prev => prev.filter(c => c.id !== cardId))

        // Update local events
        const updatedCard: CalendarCard = existingCard ?? {
          id: updatedDto.id,
          title: updatedDto.title,
          listId: updatedDto.listId,
          listTitle: '',
          position: updatedDto.position,
          dueDate: updatedDto.dueDate,
          assignees: [],
          labels: [],
        }
        const eventInput = mapCardToCalendarEvent({
          ...updatedCard,
          dueDate: updatedDto.dueDate,
        })

        setEvents(prev => {
          const index = prev.findIndex(e => e.id === cardId)
          if (index >= 0) {
            const next = [...prev]
            next[index] = eventInput
            return next
          }
          return [...prev, eventInput]
        })

        setLastReschedule({
          cardId,
          previousDueDate: oldDueDate ?? null,
          newDueDate: newDueDateIso,
          cardTitle: updatedDto.title,
        })

        return { success: true, previousDueDate: oldDueDate ?? null }
      } catch (err: unknown) {
        const message =
          err instanceof ApiError
            ? err.message
            : 'Đã xảy ra lỗi khi cập nhật hạn chót. Vui lòng thử lại sau.'
        setError(message)
        return { success: false, error: message }
      }
    },
    [boardId, canEdit, events, syncWithBoardStore],
  )

  /**
   * Clears a card's due date, removing it from Calendar and adding it to Unscheduled list.
   */
  const unscheduleCard = useCallback(
    async (cardId: string): Promise<{ success: boolean; error?: string }> => {
      if (!canEdit) {
        const message = 'Bạn không có quyền thay đổi hạn chót.'
        setError(message)
        return { success: false, error: message }
      }

      setError(null)
      try {
        await dueDateApi.update(cardId, null)

        syncWithBoardStore(cardId, null)

        // Find existing event to retain card metadata for unscheduled list
        const existingEvent = events.find(e => e.id === cardId)
        const rawCard = existingEvent?.extendedProps?.card as CalendarCard | undefined

        setEvents(prev => prev.filter(e => e.id !== cardId))

        if (rawCard) {
          setUnscheduledCards(prev => [
            ...prev.filter(c => c.id !== cardId),
            { ...rawCard, dueDate: null },
          ])
        }

        return { success: true }
      } catch (err: unknown) {
        const message =
          err instanceof ApiError
            ? err.message
            : 'Đã xảy ra lỗi khi xóa hạn chót. Vui lòng thử lại sau.'
        setError(message)
        return { success: false, error: message }
      }
    },
    [canEdit, events, syncWithBoardStore],
  )

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
    }
  }, [])

  const undoReschedule = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    if (!lastReschedule) return { success: false, error: 'Không có thao tác nào để hoàn tác.' }
    const { cardId, previousDueDate } = lastReschedule

    try {
      const updatedDto = await dueDateApi.update(cardId, previousDueDate)
      syncWithBoardStore(cardId, updatedDto.dueDate)

      if (updatedDto.dueDate === null) {
        const existingEvent = events.find(e => e.id === cardId)
        const rawCard = existingEvent?.extendedProps?.card as CalendarCard | undefined
        setEvents(prev => prev.filter(e => e.id !== cardId))
        if (rawCard) {
          setUnscheduledCards(prev => [...prev.filter(c => c.id !== cardId), { ...rawCard, dueDate: null }])
        }
      } else {
        setUnscheduledCards(prev => prev.filter(c => c.id !== cardId))
        setEvents(prev => {
          const index = prev.findIndex(e => e.id === cardId)
          if (index >= 0) {
            const next = [...prev]
            next[index] = { ...next[index], start: updatedDto.dueDate! }
            return next
          }
          return prev
        })
      }

      setLastReschedule(null)
      return { success: true }
    } catch (err: unknown) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Không thể hoàn tác hạn chót. Vui lòng thử lại sau.'
      setError(message)
      return { success: false, error: message }
    }
  }, [lastReschedule, events, syncWithBoardStore])

  const retry = useCallback(() => {
    if (lastRangeRef.current) {
      void loadRange(lastRangeRef.current.start, lastRangeRef.current.end)
    }
  }, [loadRange])

  useEffect(() => {
    // datesSet owns the initial load. Only a later archive revision invalidates
    // that range; running this on mount would issue the same GET pair twice.
    if (previousArchiveRevision.current === archiveRevision) return
    previousArchiveRevision.current = archiveRevision
    setLastReschedule(null)
    if (lastRangeRef.current) {
      void loadRange(lastRangeRef.current.start, lastRangeRef.current.end)
    }
  }, [archiveRevision, loadRange])

  return {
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
    clearLastReschedule: () => setLastReschedule(null),
    unscheduleCard,
    clearError: () => setError(null),
  }
}
