// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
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
  it('UT-API-001: định dạng chính xác start và end kèm timezone offset trong URL (%2B)', async () => {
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

  it('UT-API-002: fetchAllCalendarCards lặp tải qua các trang đến khi nextOffset là null và deduplicate ID', async () => {
    const card1 = createCard(1, { dueDate: '2026-11-10T00:00:00.000Z' })
    const card2 = createCard(2, { dueDate: '2026-11-15T00:00:00.000Z' })
    const card3 = createCard(3, { dueDate: '2026-11-20T00:00:00.000Z' })

    const apiRequestSpy = vi
      .spyOn(api, 'apiRequest')
      .mockResolvedValueOnce(pageResponse([card1, card2], 2))
      .mockResolvedValueOnce(pageResponse([card2, card3], null)) // card2 trùng lặp giữa 2 trang

    const result = await fetchAllCalendarCards(
      'board-1',
      '2026-11-01T00:00:00+07:00',
      '2026-12-01T00:00:00+07:00',
    )

    expect(apiRequestSpy).toHaveBeenCalledTimes(2)
    expect(result).toHaveLength(3)
    expect(result.map(c => c.id)).toEqual([card1.id, card2.id, card3.id])
  })

  it('UT-API-003: ném lỗi AbortError khi AbortSignal bị hủy giữa chừng', async () => {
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

  it('UT-API-004: fetchUnscheduledCards sử dụng bộ lọc dueDateFilter=no_due_date và phân trang qua các trang', async () => {
    const cardUnscheduled1 = createCard(1, { dueDate: null })
    const cardUnscheduled2 = createCard(2, { dueDate: null })

    const apiRequestSpy = vi
      .spyOn(api, 'apiRequest')
      .mockResolvedValueOnce(pageResponse([cardUnscheduled1], 50))
      .mockResolvedValueOnce(pageResponse([cardUnscheduled2], null))

    const result = await fetchUnscheduledCards('board-1')

    expect(apiRequestSpy).toHaveBeenCalledTimes(2)
    const firstUrl = apiRequestSpy.mock.calls[0][0]
    expect(firstUrl).toContain('dueDateFilter=no_due_date')
    expect(firstUrl).toContain('limit=50')
    expect(firstUrl).toContain('offset=0')
    expect(firstUrl).not.toContain('start=')
    expect(firstUrl).not.toContain('end=')

    const secondUrl = apiRequestSpy.mock.calls[1][0]
    expect(secondUrl).toContain('offset=50')

    expect(result).toHaveLength(2)
    expect(result.map(c => c.id)).toEqual([cardUnscheduled1.id, cardUnscheduled2.id])
    expect(result.every(c => c.dueDate === null)).toBe(true)
  })

  it('UT-API-005: từ chối và ném lỗi 502 khi response từ server không hợp lệ theo Zod schema', async () => {
    vi.spyOn(api, 'apiRequest').mockResolvedValueOnce({
      data: { cards: [{ invalid: 'data' }], nextOffset: null },
    })

    await expect(
      getCalendarCards('board-1', {
        start: '2026-11-01T00:00:00+07:00',
        end: '2026-12-01T00:00:00+07:00',
      }),
    ).rejects.toThrow('Phản hồi danh sách thẻ từ máy chủ không hợp lệ.')
  })

  it('UT-API-006: ném lỗi 409 SESSION_CHANGED khi phiên đăng nhập thay đổi trong lúc đang request', async () => {
    vi.spyOn(api, 'apiRequest').mockImplementationOnce(async () => {
      // Giả lập phiên đăng nhập thay đổi (token mới)
      useAuthStore.setState({ token: 'new-token' })
      return pageResponse([])
    })

    await expect(
      getCalendarCards('board-1', {
        start: '2026-11-01T00:00:00+07:00',
        end: '2026-12-01T00:00:00+07:00',
      }),
    ).rejects.toThrow('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.')
  })
})
