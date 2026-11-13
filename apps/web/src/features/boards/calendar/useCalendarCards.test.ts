// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { dueDateApi } from '../due-date/dueDateApi'
import * as calendarApi from './calendarApi'
import { useCalendarCards } from './useCalendarCards'
import type { CalendarCard } from './calendarTypes'
import type { Board } from '../types/board.types'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const createMockCard = (n: number, extra: Partial<CalendarCard> = {}): CalendarCard => ({
  id: uuid(n),
  title: `Thẻ ${n}`,
  listId: uuid(100),
  listTitle: 'Backlog',
  position: 'a0',
  dueDate: null,
  assignees: [],
  labels: [],
  ...extra,
})

const createTestBoard = (role: 'Admin' | 'Member' | 'Observer' = 'Member'): Board => ({
  id: 'board-test',
  name: 'Dự án FlowBoard',
  workspaceId: 'ws-1',
  role,
  lists: [
    {
      id: uuid(100),
      title: 'Backlog',
      cards: [
        {
          id: uuid(1),
          title: 'Thẻ 1',
          position: 'a0',
          dueDate: null,
          labelIds: [],
        },
        {
          id: uuid(2),
          title: 'Thẻ 2',
          position: 'a1',
          dueDate: '2026-11-20T00:00:00.000Z',
          labelIds: [],
        },
      ],
    },
  ],
})

beforeEach(() => {
  useBoardStore.setState({
    boards: [createTestBoard('Member')],
    currentBoardId: 'board-test',
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useCalendarCards hook - PBI-030 Optimistic Update & Rollback', () => {
  it('tải danh sách thẻ sự kiện và thẻ chưa lên lịch đồng thời qua loadRange', async () => {
    const scheduledCard = createMockCard(2, { dueDate: '2026-11-20T02:00:00.000Z' })
    const unscheduledCard = createMockCard(1, { dueDate: null })

    vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValueOnce([scheduledCard])
    vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValueOnce([unscheduledCard])

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date('2026-11-01'), new Date('2026-12-01'))
    })

    expect(result.current.events).toHaveLength(1)
    expect(result.current.events[0].id).toBe(scheduledCard.id)
    expect(result.current.unscheduledCards).toHaveLength(1)
    expect(result.current.unscheduledCards[0].id).toBe(unscheduledCard.id)
    expect(result.current.error).toBeNull()
  })

  it('rescheduleCard: chuyển thẻ từ Chưa lên lịch sang Lịch thành công và đồng bộ BoardStore', async () => {
    const unscheduledCard = createMockCard(1, { dueDate: null })
    vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValueOnce([])
    vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValueOnce([unscheduledCard])

    const updatedDto = {
      id: unscheduledCard.id,
      listId: unscheduledCard.listId,
      title: unscheduledCard.title,
      position: unscheduledCard.position,
      dueDate: '2026-11-25T02:00:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-25T00:00:00.000Z',
    }
    const updateSpy = vi.spyOn(dueDateApi, 'update').mockResolvedValueOnce(updatedDto)

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date('2026-11-01'), new Date('2026-12-01'))
    })

    expect(result.current.unscheduledCards).toHaveLength(1)
    expect(result.current.events).toHaveLength(0)

    // Thực hiện kéo thẻ vào ngày 25/11/2026
    let res: { success: boolean; error?: string } = { success: false }
    await act(async () => {
      res = await result.current.rescheduleCard(
        unscheduledCard.id,
        new Date('2026-11-25T09:00:00'),
        unscheduledCard,
      )
    })

    expect(res.success).toBe(true)
    expect(updateSpy).toHaveBeenCalledWith(unscheduledCard.id, expect.stringContaining('2026-11-25'))

    // Thẻ biến mất khỏi Unscheduled và xuất hiện trên Calendar Events
    expect(result.current.unscheduledCards).toHaveLength(0)
    expect(result.current.events).toHaveLength(1)
    expect(result.current.events[0].id).toBe(unscheduledCard.id)

    // Đồng bộ store
    const storeCard = useBoardStore
      .getState()
      .getBoardById('board-test')
      ?.lists[0].cards.find(c => c.id === unscheduledCard.id)
    expect(storeCard?.dueDate).toBe(updatedDto.dueDate)
  })

  it('rescheduleCard: rollback hoàn tác thẻ về Chưa lên lịch khi API gặp lỗi 500', async () => {
    const unscheduledCard = createMockCard(1, { title: 'Thẻ Gặp Lỗi', dueDate: null })
    vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValueOnce([])
    vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValueOnce([unscheduledCard])

    vi.spyOn(dueDateApi, 'update').mockRejectedValueOnce(
      new ApiError('Lỗi máy chủ nội bộ', 500, 'INTERNAL_ERROR'),
    )

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date('2026-11-01'), new Date('2026-12-01'))
    })

    let res: { success: boolean; error?: string } = { success: true }
    await act(async () => {
      res = await result.current.rescheduleCard(
        unscheduledCard.id,
        new Date('2026-11-25T09:00:00'),
        unscheduledCard,
      )
    })

    expect(res.success).toBe(false)
    expect(result.current.error).toBe('Lỗi máy chủ nội bộ')

    // Thẻ được hoàn tác trở lại danh sách Chưa lên lịch
    expect(result.current.unscheduledCards).toHaveLength(1)
    expect(result.current.unscheduledCards[0].id).toBe(unscheduledCard.id)
    expect(result.current.events).toHaveLength(0)
  })

  it('unscheduleCard: xóa hạn chót thành công, chuyển thẻ từ Lịch về Chưa lên lịch', async () => {
    const scheduledCard = createMockCard(2, {
      title: 'Thẻ Cần Xóa Hạn',
      dueDate: '2026-11-20T02:00:00.000Z',
    })
    vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValueOnce([scheduledCard])
    vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValueOnce([])

    const updateSpy = vi.spyOn(dueDateApi, 'update').mockResolvedValueOnce({
      id: scheduledCard.id,
      listId: scheduledCard.listId,
      title: scheduledCard.title,
      position: scheduledCard.position,
      dueDate: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-20T00:00:00.000Z',
    })

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date('2026-11-01'), new Date('2026-12-01'))
    })

    expect(result.current.events).toHaveLength(1)
    expect(result.current.unscheduledCards).toHaveLength(0)

    let res: { success: boolean; error?: string } = { success: false }
    await act(async () => {
      res = await result.current.unscheduleCard(scheduledCard.id)
    })

    expect(res.success).toBe(true)
    expect(updateSpy).toHaveBeenCalledWith(scheduledCard.id, null)

    // Thẻ biến mất khỏi Lịch và xuất hiện trong Chưa lên lịch
    expect(result.current.events).toHaveLength(0)
    expect(result.current.unscheduledCards).toHaveLength(1)
    expect(result.current.unscheduledCards[0].id).toBe(scheduledCard.id)
    expect(result.current.unscheduledCards[0].dueDate).toBeNull()
  })

  it('unscheduleCard: rollback hoàn tác thẻ về Lịch khi xóa hạn chót gặp lỗi', async () => {
    const scheduledCard = createMockCard(2, {
      title: 'Thẻ Xóa Lỗi',
      dueDate: '2026-11-20T02:00:00.000Z',
    })
    vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValueOnce([scheduledCard])
    vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValueOnce([])

    vi.spyOn(dueDateApi, 'update').mockRejectedValueOnce(
      new ApiError('Không thể xóa hạn chót', 500),
    )

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date('2026-11-01'), new Date('2026-12-01'))
    })

    let res: { success: boolean; error?: string } = { success: true }
    await act(async () => {
      res = await result.current.unscheduleCard(scheduledCard.id)
    })

    expect(res.success).toBe(false)
    expect(result.current.error).toBe('Không thể xóa hạn chót')

    // Hoàn tác: Thẻ vẫn hiển thị trên Lịch, không xuất hiện ở Chưa lên lịch
    expect(result.current.events).toHaveLength(1)
    expect(result.current.events[0].id).toBe(scheduledCard.id)
    expect(result.current.unscheduledCards).toHaveLength(0)
  })

  it('từ chối thao tác khi người dùng có vai trò Observer (chỉ xem)', async () => {
    useBoardStore.setState({
      boards: [createTestBoard('Observer')],
      currentBoardId: 'board-test',
    })

    const { result } = renderHook(() => useCalendarCards('board-test'))
    expect(result.current.canEdit).toBe(false)

    let res = await result.current.rescheduleCard(uuid(1), new Date('2026-11-25'))
    expect(res.success).toBe(false)
    expect(res.error).toBe('Bạn không có quyền thay đổi hạn chót.')

    res = await result.current.unscheduleCard(uuid(2))
    expect(res.success).toBe(false)
    expect(res.error).toBe('Bạn không có quyền thay đổi hạn chót.')
  })
})
