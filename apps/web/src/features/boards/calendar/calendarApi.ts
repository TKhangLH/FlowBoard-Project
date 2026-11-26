import { apiRequest, ApiError } from '../../../api'
import { apiSessionRevision } from '../../auth/apiSession'
import { getApiAuthOptions } from '../../auth/stores/useAuthStore'
import { tableResponseSchema, type TableCard } from '../table/tableApi'
import type { CalendarQueryOptions } from './calendarTypes'

export const calendarSessionRevision = apiSessionRevision

export async function getCalendarCards(boardId: string, options: CalendarQueryOptions = {}) {
  const auth = getApiAuthOptions()

  const params = new URLSearchParams()
  params.set('archived', 'false')
  if (options.start !== undefined) params.set('start', options.start)
  if (options.end !== undefined) params.set('end', options.end)
  if (options.dueDateFilter !== undefined) params.set('dueDateFilter', options.dueDateFilter)
  params.set('limit', String(options.limit ?? 50))
  params.set('offset', String(options.offset ?? 0))

  const url = `/api/boards/${encodeURIComponent(boardId)}/cards?${params.toString()}`

  const response = await apiRequest<unknown>(
    url,
    { method: 'GET' },
    auth,
  )

  if (!auth.isSessionCurrent()) {
    throw new ApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'SESSION_CHANGED')
  }

  const parsed = tableResponseSchema.safeParse(response)
  if (!parsed.success) {
    throw new ApiError('Phản hồi danh sách thẻ từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  }

  return parsed.data.data
}

/**
 * Exhaustively fetches all cards in the [start, end) range across all pages.
 * Deduplicates cards by id and respects AbortSignal.
 */
export async function fetchAllCalendarCards(
  boardId: string,
  start: string,
  end: string,
  signal?: AbortSignal,
): Promise<TableCard[]> {
  let offset: number | null = 0
  const cardMap = new Map<string, TableCard>()

  while (offset !== null) {
    if (signal?.aborted) {
      throw new DOMException('Yêu cầu tải thẻ đã bị hủy.', 'AbortError')
    }

    const page = await getCalendarCards(boardId, {
      start,
      end,
      limit: 50,
      offset,
    })

    if (signal?.aborted) {
      throw new DOMException('Yêu cầu tải thẻ đã bị hủy.', 'AbortError')
    }

    for (const card of page.cards) {
      cardMap.set(card.id, card)
    }

    offset = page.nextOffset
  }

  return Array.from(cardMap.values())
}

/**
 * Fetches unscheduled cards (dueDate === null) for the given board.
 * Uses the backend filter `dueDateFilter=no_due_date` without start/end.
 */
export async function fetchUnscheduledCards(
  boardId: string,
  signal?: AbortSignal,
): Promise<TableCard[]> {
  let offset: number | null = 0
  const unscheduled: TableCard[] = []

  while (offset !== null) {
    if (signal?.aborted) {
      throw new DOMException('Yêu cầu tải thẻ đã bị hủy.', 'AbortError')
    }

    const page = await getCalendarCards(boardId, {
      dueDateFilter: 'no_due_date',
      limit: 50,
      offset,
    })

    if (signal?.aborted) {
      throw new DOMException('Yêu cầu tải thẻ đã bị hủy.', 'AbortError')
    }

    for (const card of page.cards) {
      if (!card.dueDate) {
        unscheduled.push(card)
      }
    }

    offset = page.nextOffset
  }

  return unscheduled
}
