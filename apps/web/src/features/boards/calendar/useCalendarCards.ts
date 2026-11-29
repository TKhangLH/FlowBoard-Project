import { useCallback, useEffect, useRef, useState } from 'react'
import type { EventInput } from '@fullcalendar/core'
import { ApiError } from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { canEditDueDate } from '../due-date/dueDate'
import { dueDateApi } from '../due-date/dueDateApi'
import { fetchAllCalendarCards, fetchUnscheduledCards } from './calendarApi'
import type { CalendarCard } from './calendarTypes'
import { useArchiveState, useArchiveStore } from '../archive/archiveStore'
import { isCurrentSource, isFresh, useBoardViewCache } from '../boardViewCacheState'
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
  const cache = useBoardViewCache()?.calendar
  const [events, setEvents] = useState<EventInput[]>([])
  const [unscheduledCards, setUnscheduledCards] = useState<CalendarCard[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastReschedule, setLastReschedule] = useState<LastRescheduleInfo | null>(null)

  const abortControllerRef = useRef<AbortController | null>(null)
  const displayedRange = useRef<string | null>(null)
  const lastRangeRef = useRef<{ start: Date; end: Date } | null>(null)
  const archiveRevision = useArchiveState(boardId).revision
  const previousArchiveRevision = useRef(archiveRevision)

  const board = useBoardStore(state => state.getBoardById(boardId))
  const sourceLists = cache ? board?.lists : undefined
  const sourceLabels = cache ? board?.labels : undefined
  const previousSource = useRef({ lists: sourceLists, labels: sourceLabels })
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
    async (start: Date, end: Date, force = false) => {
      lastRangeRef.current = { start, end }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      const controller = new AbortController()
      abortControllerRef.current = controller

      const startIso = formatLocalIsoWithOffset(start)
      const endIso = formatLocalIsoWithOffset(end)
      setError(null)
      const key = JSON.stringify([boardId, startIso, endIso])
      const cached = cache?.read(key)
      const board = useBoardStore.getState().getBoardById(boardId)
      const revision = useArchiveStore.getState().boards[boardId]?.revision ?? 0
      if (cached) {
        if (displayedRange.current !== key) {
          displayedRange.current = key
          setEvents(cached.data.cards.map(mapCardToCalendarEvent))
          setUnscheduledCards(cached.data.unscheduled)
        }
        if (!force && isFresh(cached) && isCurrentSource(cached.data, board, revision)) {
          setLoading(false)
          return
        }
      }
      setLoading(!cached)

      try {
        const [cards, unscheduled] = await Promise.all([
          fetchAllCalendarCards(boardId, startIso, endIso, controller.signal),
          fetchUnscheduledCards(boardId, controller.signal),
        ])

        if (controller.signal.aborted) return
        cache?.write(key, { cards, unscheduled, lists: board?.lists, labels: board?.labels, archiveRevision: revision })
        displayedRange.current = key

        const mappedEvents = cards.map(mapCardToCalendarEvent)
        setEvents(mappedEvents)
        setUnscheduledCards(unscheduled)
      } catch (err: unknown) {
        if (controller.signal.aborted) return
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        if (err instanceof ApiError && [401, 403, 404].includes(err.status)) {
          cache?.remove(key)
          displayedRange.current = null
          setEvents([])
          setUnscheduledCards([])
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
    [boardId, cache],
  )

  /**
   * Updates a card's due date to a target Date.
   * Performs an instant optimistic UI update, then calls dueDateApi.update().
   * Rolls back to previous state snapshot if the API request fails.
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

      // 1. Snapshot previous state for rollback
      const prevEvents = events
      const prevUnscheduled = unscheduledCards

      // 2. Resolve card metadata
      const cardToMove: CalendarCard =
        existingCard ??
        (prevEvents.find(e => e.id === cardId)?.extendedProps?.card as CalendarCard | undefined) ?? {
          id: cardId,
          title: '',
          listId: '',
          listTitle: '',
          position: '',
          dueDate: newDueDateIso,
          assignees: [],
          labels: [],
        }

      const optimisticCard: CalendarCard = {
        ...cardToMove,
        dueDate: newDueDateIso,
      }
      const optimisticEvent = mapCardToCalendarEvent(optimisticCard)

      // 3. Optimistic update: remove from unscheduled and update calendar events immediately
      setUnscheduledCards(prev => prev.filter(c => c.id !== cardId))
      setEvents(prev => {
        const index = prev.findIndex(e => e.id === cardId)
        if (index >= 0) {
          const next = [...prev]
          next[index] = optimisticEvent
          return next
        }
        return [...prev, optimisticEvent]
      })

      try {
        const updatedDto = await dueDateApi.update(cardId, newDueDateIso)

        // 4. Sync with BoardStore
        syncWithBoardStore(cardId, updatedDto.dueDate)

        // 5. Reconcile with authoritative server response
        const serverCard: CalendarCard = {
          ...cardToMove,
          id: updatedDto.id,
          title: updatedDto.title,
          listId: updatedDto.listId,
          position: updatedDto.position,
          dueDate: updatedDto.dueDate,
        }
        const serverEvent = mapCardToCalendarEvent(serverCard)

        setEvents(prev => {
          const index = prev.findIndex(e => e.id === cardId)
          if (index >= 0) {
            const next = [...prev]
            next[index] = serverEvent
            return next
          }
          return [...prev, serverEvent]
        })

        setLastReschedule({
          cardId,
          previousDueDate: oldDueDate ?? null,
          newDueDate: newDueDateIso,
          cardTitle: updatedDto.title,
        })

        return { success: true, previousDueDate: oldDueDate ?? null }
      } catch (err: unknown) {
        // 6. Rollback snapshot on failure
        setEvents(prevEvents)
        setUnscheduledCards(prevUnscheduled)

        const message =
          err instanceof ApiError
            ? err.message
            : 'Đã xảy ra lỗi khi cập nhật hạn chót. Vui lòng thử lại sau.'
        setError(message)
        return { success: false, error: message }
      }
    },
    [boardId, canEdit, events, unscheduledCards, syncWithBoardStore],
  )

  /**
   * Clears a card's due date, removing it from Calendar and adding it to Unscheduled list.
   * Performs an instant optimistic UI update, then calls dueDateApi.update(cardId, null).
   * Rolls back to previous state snapshot if the API request fails.
   */
  const unscheduleCard = useCallback(
    async (cardId: string): Promise<{ success: boolean; error?: string }> => {
      if (!canEdit) {
        const message = 'Bạn không có quyền thay đổi hạn chót.'
        setError(message)
        return { success: false, error: message }
      }

      setError(null)

      // 1. Snapshot previous state for rollback
      const prevEvents = events
      const prevUnscheduled = unscheduledCards

      // 2. Find existing event to retain card metadata for unscheduled list
      const existingEvent = events.find(e => e.id === cardId)
      const rawCard = existingEvent?.extendedProps?.card as CalendarCard | undefined

      // 3. Optimistic update: remove from Calendar events and append to Unscheduled list
      setEvents(prev => prev.filter(e => e.id !== cardId))
      if (rawCard) {
        setUnscheduledCards(prev => [
          ...prev.filter(c => c.id !== cardId),
          { ...rawCard, dueDate: null },
        ])
      }

      try {
        await dueDateApi.update(cardId, null)

        // 4. Sync with BoardStore
        syncWithBoardStore(cardId, null)

        return { success: true }
      } catch (err: unknown) {
        // 5. Rollback snapshot on failure
        setEvents(prevEvents)
        setUnscheduledCards(prevUnscheduled)

        const message =
          err instanceof ApiError
            ? err.message
            : 'Đã xảy ra lỗi khi xóa hạn chót. Vui lòng thử lại sau.'
        setError(message)
        return { success: false, error: message }
      }
    },
    [canEdit, events, unscheduledCards, syncWithBoardStore],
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
      void loadRange(lastRangeRef.current.start, lastRangeRef.current.end, true)
    }
  }, [loadRange])

  useEffect(() => {
    // datesSet owns the initial load. Changes to the shared board refresh that range.
    const archiveChanged = previousArchiveRevision.current !== archiveRevision
    const sourceChanged = previousSource.current.lists !== sourceLists || previousSource.current.labels !== sourceLabels
    previousSource.current = { lists: sourceLists, labels: sourceLabels }
    if (!archiveChanged && !sourceChanged) return
    previousArchiveRevision.current = archiveRevision
    if (archiveChanged) setLastReschedule(null)
    if (lastRangeRef.current) {
      void loadRange(lastRangeRef.current.start, lastRangeRef.current.end)
    }
  }, [archiveRevision, loadRange, sourceLists, sourceLabels])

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
