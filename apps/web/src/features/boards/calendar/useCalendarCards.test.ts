// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import { dueDateApi } from '../due-date/dueDateApi'
import { useBoardStore } from '../stores/useBoardStore'
import { useCalendarCards } from './useCalendarCards'
import type { CalendarCard } from './calendarTypes'
import type { Board } from '../types/board.types'
import { useArchiveStore } from '../archive/archiveStore'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const createMockCard = (n: number, extra: Partial<CalendarCard> = {}): CalendarCard => ({
  id: uuid(n),
  title: `Thẻ ${n}`,
  listId: uuid(100),
  listTitle: 'Cần làm',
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
      title: 'Cần làm',
      cards: [
        {
          id: uuid(1),
          title: 'Thẻ A',
          position: 'a0',
          dueDate: '2026-11-15T09:00:00.000Z',
          labelIds: [],
        },
      ],
    },
  ],
})

describe('useCalendarCards hook', () => {
  beforeEach(() => {
    useArchiveStore.setState({ boards: {} })
    useBoardStore.setState({
      boards: [createTestBoard('Member')],
      currentBoardId: 'board-test',
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reloads the same viewed range after archive and restore revisions without another mount load', async () => {
    const scheduled = createMockCard(1, { dueDate: '2026-11-15T09:00:00.000Z' })
    let visible = true
    const request = vi.spyOn(api, 'apiRequest').mockImplementation(async (path: string) => {
      const url = new URL(path, 'http://localhost')
      expect(url.pathname).toBe('/api/boards/board-test/cards')
      expect(url.searchParams.get('archived')).toBe('false')
      return { data: { cards: visible ? [scheduled] : [], nextOffset: null } }
    })
    const { result } = renderHook(() => useCalendarCards('board-test'))
    expect(request).not.toHaveBeenCalled()
    await act(async () => {
      await result.current.loadRange(new Date(2026, 10, 1), new Date(2026, 11, 1))
    })
    expect(request).toHaveBeenCalledTimes(2)
    expect(result.current.events.map(event => event.id)).toEqual([scheduled.id])
    const initialRange = new URL(request.mock.calls[0][0], 'http://localhost').searchParams

    for (const revision of [1, 2]) {
      visible = revision === 2
      await act(async () => {
        useArchiveStore.setState({ boards: { 'board-test': {
          loading: false, pending: false, needsRefresh: false, error: null, revision, catalogReady: true,
        } } })
      })
      expect(request).toHaveBeenCalledTimes(2 + revision * 2)
      expect(result.current.events.map(event => event.id)).toEqual(visible ? [scheduled.id] : [])
      const refreshedRange = new URL(request.mock.calls[revision * 2][0], 'http://localhost').searchParams
      expect(refreshedRange.get('start')).toBe(initialRange.get('start'))
      expect(refreshedRange.get('end')).toBe(initialRange.get('end'))
    }
  })

  it('rescheduleCard thành công: gọi dueDateApi.update, sync boardStore và lưu lastReschedule', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockResolvedValue({
      data: { cards: [cardA], nextOffset: null },
    })

    const newTarget = new Date(2026, 10, 20, 9, 0, 0)
    const updateSpy = vi.spyOn(dueDateApi, 'update').mockResolvedValue({
      id: cardA.id,
      listId: cardA.listId,
      title: cardA.title,
      position: cardA.position,
      dueDate: newTarget.toISOString(),
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
    })

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date(2026, 10, 1), new Date(2026, 10, 30))
    })

    let res: { success: boolean } = { success: false }
    await act(async () => {
      res = await result.current.rescheduleCard(cardA.id, newTarget)
    })

    expect(res.success).toBe(true)
    expect(updateSpy).toHaveBeenCalledWith(cardA.id, expect.stringContaining('2026-11-20'))

    // Verify lastReschedule is recorded
    expect(result.current.lastReschedule).toEqual({
      cardId: cardA.id,
      previousDueDate: '2026-11-15T09:00:00.000Z',
      newDueDate: expect.stringContaining('2026-11-20'),
      cardTitle: 'Thẻ A',
    })

    // Verify BoardStore is synchronized
    const cardInStore = useBoardStore
      .getState()
      .getBoardById('board-test')
      ?.lists[0].cards.find(c => c.id === cardA.id)
    expect(cardInStore?.dueDate).toBe(newTarget.toISOString())
  })

  it('undoReschedule hoàn tác lại hạn chót cũ và đồng bộ lại BoardStore', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockResolvedValue({
      data: { cards: [cardA], nextOffset: null },
    })

    const updateSpy = vi.spyOn(dueDateApi, 'update')
      .mockResolvedValueOnce({
        id: cardA.id,
        listId: cardA.listId,
        title: cardA.title,
        position: cardA.position,
        dueDate: '2026-11-22T09:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-12T00:00:00.000Z',
      })
      .mockResolvedValueOnce({
        id: cardA.id,
        listId: cardA.listId,
        title: cardA.title,
        position: cardA.position,
        dueDate: '2026-11-15T09:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-12T00:00:00.000Z',
      })

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date(2026, 10, 1), new Date(2026, 10, 30))
    })

    await act(async () => {
      await result.current.rescheduleCard(cardA.id, new Date(2026, 10, 22))
    })

    expect(result.current.lastReschedule).not.toBeNull()

    // Tiến hành hoàn tác (Undo)
    await act(async () => {
      const undoRes = await result.current.undoReschedule()
      expect(undoRes.success).toBe(true)
    })

    expect(updateSpy).toHaveBeenLastCalledWith(cardA.id, '2026-11-15T09:00:00.000Z')
    expect(result.current.lastReschedule).toBeNull()

    // Store phục hồi lại ngày cũ
    const cardInStore = useBoardStore
      .getState()
      .getBoardById('board-test')
      ?.lists[0].cards.find(c => c.id === cardA.id)
    expect(cardInStore?.dueDate).toBe('2026-11-15T09:00:00.000Z')
  })

  it('rescheduleCard thất bại khi API lỗi: trả về success: false và cập nhật error state', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockResolvedValue({
      data: { cards: [cardA], nextOffset: null },
    })

    vi.spyOn(dueDateApi, 'update').mockRejectedValue(
      new api.ApiError('Lỗi cập nhật', 500),
    )

    const { result } = renderHook(() => useCalendarCards('board-test'))

    await act(async () => {
      await result.current.loadRange(new Date(2026, 10, 1), new Date(2026, 10, 30))
    })

    let res: { success: boolean; error?: string } = { success: false }
    await act(async () => {
      res = await result.current.rescheduleCard(cardA.id, new Date(2026, 10, 25))
    })

    expect(res.success).toBe(false)
    expect(result.current.error).toBe('Lỗi cập nhật')
    expect(result.current.lastReschedule).toBeNull()
  })

  it('Observer không được phép kéo thả hoặc đổi hạn chót', async () => {
    useBoardStore.setState({
      boards: [createTestBoard('Observer')],
      currentBoardId: 'board-test',
    })

    const { result } = renderHook(() => useCalendarCards('board-test'))

    let res: { success: boolean; error?: string } = { success: false }
    await act(async () => {
      res = await result.current.rescheduleCard(uuid(1), new Date())
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain('Bạn không có quyền thay đổi hạn chót.')
  })
})
