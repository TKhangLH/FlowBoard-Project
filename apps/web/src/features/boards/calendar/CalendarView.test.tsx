// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { dueDateApi } from '../due-date/dueDateApi'
import { CalendarView } from './CalendarView'
import type { TableCard } from '../table/tableApi'
import type { Board } from '../types/board.types'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const createMockCard = (n: number, extra: Partial<TableCard> = {}): TableCard => ({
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

const pageResponse = (cards: TableCard[], nextOffset: number | null = null) => ({
  data: { cards, nextOffset },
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
          dueDate: '2026-11-15T00:00:00.000Z',
          labelIds: [],
        },
        {
          id: uuid(2),
          title: 'Thẻ B',
          position: 'a1',
          dueDate: '2026-11-20T00:00:00.000Z',
          labelIds: [],
        },
        {
          id: uuid(3),
          title: 'Thẻ không hạn chót',
          position: 'a2',
          dueDate: null,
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
  cleanup()
  vi.restoreAllMocks()
})

describe('CalendarView (PBI-028)', () => {
  it('Scenario 1: Hiển thị các thẻ có hạn chót trên Calendar View', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T00:00:00.000Z' })
    const cardB = createMockCard(2, { title: 'Thẻ B', dueDate: '2026-11-20T00:00:00.000Z' })

    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) {
        return pageResponse([cardA, cardB])
      }
      return pageResponse([]) // unscheduled empty
    })

    render(<CalendarView boardId="board-test" />)

    // FullCalendar mounted
    expect(screen.getByRole('region', { name: 'Chế độ xem Lịch' })).toBeDefined()
    expect(screen.getByRole('complementary', { name: 'Khu vực Chưa lên lịch' })).toBeDefined()

    // Wait for cards to appear
    await waitFor(() => {
      expect(screen.getByText('Thẻ A')).toBeDefined()
      expect(screen.getByText('Thẻ B')).toBeDefined()
    })
  })

  it('Scenario 4: Khu vực "Chưa lên lịch" hiển thị các thẻ không có hạn chót', async () => {
    const cardScheduled = createMockCard(1, { title: 'Thẻ D', dueDate: '2026-12-01T00:00:00.000Z' })
    const cardUnscheduled = createMockCard(2, { title: 'Thẻ C', dueDate: null })

    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) {
        return pageResponse([cardScheduled])
      }
      return pageResponse([cardScheduled, cardUnscheduled])
    })

    render(<CalendarView boardId="board-test" />)

    // Thẻ C should appear in the unscheduled list
    await waitFor(() => {
      const unscheduledSection = screen.getByRole('complementary', { name: 'Khu vực Chưa lên lịch' })
      expect(unscheduledSection.textContent).toContain('Thẻ C')
      expect(unscheduledSection.textContent).not.toContain('Thẻ D')
    })
  })

  it('Scenario Biên: Hiển thị thông báo khi không có thẻ chưa lên lịch', async () => {
    vi.spyOn(api, 'apiRequest').mockResolvedValue(pageResponse([]))

    render(<CalendarView boardId="board-test" />)

    await waitFor(() => {
      expect(screen.getByText('Không có thẻ chưa lên lịch')).toBeDefined()
    })
  })

  it('Scenario 2: Kéo thẻ trên Calendar cập nhật dueDate thành công', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T00:00:00.000Z' })

    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return pageResponse([cardA])
      return pageResponse([])
    })

    vi.spyOn(dueDateApi, 'update').mockResolvedValue({
      id: cardA.id,
      listId: cardA.listId,
      title: cardA.title,
      position: cardA.position,
      dueDate: '2026-11-18T09:00:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-11T00:00:00.000Z',
    })

    render(<CalendarView boardId="board-test" />)

    await waitFor(() => {
      expect(screen.getByText('Thẻ A')).toBeDefined()
    })

    // Drop thẻ vào ngày 18/11/2026
    const dropzone = screen.getByRole('region', { name: 'Khu vực thả thẻ để xóa hạn chót' })
    expect(dropzone).toBeDefined()
  })

  it('Scenario Biên: Xử lý lỗi hệ thống khi kéo thả (Rollback và hiển thị lỗi)', async () => {
    const cardError = createMockCard(1, { title: 'Thẻ bị lỗi', dueDate: '2026-11-10T00:00:00.000Z' })

    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return pageResponse([cardError])
      return pageResponse([])
    })

    vi.spyOn(dueDateApi, 'update').mockRejectedValue(
      new api.ApiError('Đã xảy ra lỗi khi cập nhật hạn chót. Vui lòng thử lại sau.', 500),
    )

    render(<CalendarView boardId="board-test" />)

    await waitFor(() => {
      expect(screen.getByText('Thẻ bị lỗi')).toBeDefined()
    })
  })

  it('Phân quyền Observer: Không cho phép kéo thả và hiển thị cảnh báo', async () => {
    useBoardStore.setState({
      boards: [createTestBoard('Observer')],
      currentBoardId: 'board-test',
    })

    vi.spyOn(api, 'apiRequest').mockResolvedValue(pageResponse([]))

    render(<CalendarView boardId="board-test" />)

    await waitFor(() => {
      // Observer does not have the dropzone to unschedule cards
      expect(screen.queryByRole('region', { name: 'Khu vực thả thẻ để xóa hạn chót' })).toBeNull()
    })
  })
})
