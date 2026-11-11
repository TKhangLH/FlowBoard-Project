// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import {
  fetchAllCalendarCards,
  fetchUnscheduledCards,
  getCalendarCards,
} from './calendarApi'
import type { TableCard } from '../table/tableApi'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const createCard = (n: number, extra: Partial<TableCard> = {}): TableCard => ({
  id: uuid(n),
  title: `Thẻ ${n}`,
  listId: uuid(100),
  listTitle: 'To Do',
  position: 'a0',
  dueDate: null,
  assignees: [],
  labels: [],
  ...extra,
})

const pageResponse = (cards: TableCard[], nextOffset: number | null = null) => ({
  data: { cards, nextOffset },
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('calendarApi', () => {
  it('correctly formats start and end with timezone offset in URL', async () => {
    const apiRequestSpy = vi.spyOn(api, 'apiRequest').mockResolvedValue(pageResponse([]))

    const start = '2026-11-01T00:00:00+07:00'
    const end = '2026-12-01T00:00:00+07:00'

    await getCalendarCards('board-1', { start, end, limit: 50, offset: 0 })

    expect(apiRequestSpy).toHaveBeenCalledTimes(1)
    const url = apiRequestSpy.mock.calls[0][0]
    expect(url).toContain('/api/boards/board-1/cards?')
    expect(url).toContain('start=2026-11-01T00%3A00%3A00%2B07%3A00')
    expect(url).toContain('end=2026-12-01T00%3A00%3A00%2B07%3A00')
    expect(url).toContain('limit=50')
    expect(url).toContain('offset=0')
  })

  it('fetchAllCalendarCards loops until nextOffset is null and deduplicates cards', async () => {
    const card1 = createCard(1, { dueDate: '2026-11-10T00:00:00.000Z' })
    const card2 = createCard(2, { dueDate: '2026-11-15T00:00:00.000Z' })
    const card3 = createCard(3, { dueDate: '2026-11-20T00:00:00.000Z' })

    const apiRequestSpy = vi
      .spyOn(api, 'apiRequest')
      .mockResolvedValueOnce(pageResponse([card1, card2], 2))
      .mockResolvedValueOnce(pageResponse([card2, card3], null)) // card2 is duplicate across pages

    const result = await fetchAllCalendarCards(
      'board-1',
      '2026-11-01T00:00:00+07:00',
      '2026-12-01T00:00:00+07:00',
    )

    expect(apiRequestSpy).toHaveBeenCalledTimes(2)
    expect(result).toHaveLength(3)
    expect(result.map(c => c.id)).toEqual([card1.id, card2.id, card3.id])
  })

  it('fetchAllCalendarCards throws AbortError when signal is aborted', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(
      fetchAllCalendarCards(
        'board-1',
        '2026-11-01T00:00:00+07:00',
        '2026-12-01T00:00:00+07:00',
        controller.signal,
      ),
    ).rejects.toThrow('Yêu cầu tải thẻ đã bị hủy.')
  })

  it('fetchUnscheduledCards retrieves cards and filters for dueDate === null', async () => {
    const cardWithDue = createCard(1, { dueDate: '2026-11-10T00:00:00.000Z' })
    const cardUnscheduled = createCard(2, { dueDate: null })

    vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(
      pageResponse([cardWithDue, cardUnscheduled], null),
    )

    const result = await fetchUnscheduledCards('board-1')

    expect(result).toHaveLength(1)
    expect(result[0].id).toBe(cardUnscheduled.id)
    expect(result[0].dueDate).toBeNull()
  })
})
