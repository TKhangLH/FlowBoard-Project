// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { dueDateApi } from '../due-date/dueDateApi'
import { CalendarView } from './CalendarView'
import type { TableCard } from '../table/tableApi'
import type { Board } from '../types/board.types'

let capturedFullCalendarProps: any = null

vi.mock('@fullcalendar/react', () => {
  return {
    default: (props: any) => {
      capturedFullCalendarProps = props
      return (
        <div data-testid="fullcalendar-mock">
          {props.events?.map((e: any) => (
            <div key={e.id} data-testid={`event-${e.id}`}>
              {e.title}
            </div>
          ))}
        </div>
      )
    },
  }
})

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

const mockPageResponse = (cards: TableCard[]) => ({
  data: { cards, nextOffset: null },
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

describe('CalendarView Drag & Drop Reschedule (PBI-029)', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      },
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      },
    })

    useBoardStore.setState({
      boards: [createTestBoard('Member')],
      currentBoardId: 'board-test',
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    capturedFullCalendarProps = null
  })

  it('TC-DD-01: Kéo thả thẻ sang ngày tương lai cập nhật dueDate và hiển thị Toast hoàn tác', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    const updateSpy = vi.spyOn(dueDateApi, 'update').mockResolvedValue({
      id: cardA.id,
      listId: cardA.listId,
      title: cardA.title,
      position: cardA.position,
      dueDate: '2026-11-25T09:00:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
    })

    render(<CalendarView boardId="board-test" />)

    // Chờ FullCalendar khởi tạo và nhận loadRange
    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    // Mô phỏng kéo thả sang ngày 25/11/2026 (tương lai)
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 5)

    const revertSpy = vi.fn()
    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardA.id,
          title: cardA.title,
          start: futureDate,
        },
        revert: revertSpy,
      })
    })

    // Kỳ vọng gọi API cập nhật
    expect(updateSpy).toHaveBeenCalledTimes(1)
    expect(updateSpy).toHaveBeenCalledWith(cardA.id, expect.any(String))
    expect(revertSpy).not.toHaveBeenCalled()

    // Kỳ vọng Toast hoàn tác xuất hiện
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Hoàn tác' })).toBeDefined()
      expect(document.querySelector('.undo-toast')?.textContent).toContain('Đã dời hạn chót thẻ "Thẻ A"')
    })
  })

  it('TC-DD-02: Nhấn "Hoàn tác" trên Toast sẽ khôi phục lại hạn chót cũ', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    const updateSpy = vi.spyOn(dueDateApi, 'update')
      .mockResolvedValueOnce({
        id: cardA.id,
        listId: cardA.listId,
        title: cardA.title,
        position: cardA.position,
        dueDate: '2026-11-25T09:00:00.000Z',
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

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 5)

    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardA.id,
          title: cardA.title,
          start: futureDate,
        },
        revert: vi.fn(),
      })
    })

    const undoButton = await screen.findByRole('button', { name: 'Hoàn tác' })
    await act(async () => {
      fireEvent.click(undoButton)
    })

    // Verify API called second time with old date
    expect(updateSpy).toHaveBeenLastCalledWith(cardA.id, '2026-11-15T09:00:00.000Z')

    // Toast biến mất sau khi hoàn tác thành công
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Hoàn tác' })).toBeNull()
    })
  })

  it('TC-DD-03: Kéo thẻ vào ngày quá khứ mở RescheduleConfirmModal và rollback nếu nhấn Hủy', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    const updateSpy = vi.spyOn(dueDateApi, 'update')

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    const pastDate = new Date()
    pastDate.setDate(pastDate.getDate() - 3)

    const revertSpy = vi.fn()
    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardA.id,
          title: cardA.title,
          start: pastDate,
        },
        revert: revertSpy,
      })
    })

    // Modal xuất hiện
    expect(screen.getAllByText('Xác nhận thay đổi hạn chót')[0]).toBeDefined()
    expect(screen.getByRole('alert').textContent).toContain('quá khứ')

    // Nhấn Hủy thao tác
    const cancelButton = screen.getByRole('button', { name: 'Hủy thao tác' })
    fireEvent.click(cancelButton)

    // Revert được gọi, API không bị kích hoạt
    expect(revertSpy).toHaveBeenCalledTimes(1)
    expect(updateSpy).not.toHaveBeenCalled()
    expect(screen.queryByText('Xác nhận thay đổi hạn chót')).toBeNull()
  })

  it('TC-DD-04: Kéo thẻ vào ngày quá khứ và nhấn "Xác nhận đổi ngày" sẽ gọi API cập nhật', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    const pastDate = new Date()
    pastDate.setDate(pastDate.getDate() - 3)

    const updateSpy = vi.spyOn(dueDateApi, 'update').mockResolvedValue({
      id: cardA.id,
      listId: cardA.listId,
      title: cardA.title,
      position: cardA.position,
      dueDate: pastDate.toISOString(),
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
    })

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    const revertSpy = vi.fn()
    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardA.id,
          title: cardA.title,
          start: pastDate,
        },
        revert: revertSpy,
      })
    })

    const confirmButton = screen.getByRole('button', { name: 'Xác nhận đổi ngày' })
    await act(async () => {
      fireEvent.click(confirmButton)
    })

    // API được gọi sau khi xác nhận
    expect(updateSpy).toHaveBeenCalledTimes(1)
    expect(revertSpy).not.toHaveBeenCalled()
    expect(screen.queryByText('Xác nhận thay đổi hạn chót')).toBeNull()
  })

  it('TC-DD-05: Khi API cập nhật thất bại (500), tự động rollback gọi revert() và hiển thị alert lỗi', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    vi.spyOn(dueDateApi, 'update').mockRejectedValue(
      new api.ApiError('Máy chủ lỗi 500 khi lưu hạn chót', 500),
    )

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 2)

    const revertSpy = vi.fn()
    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardA.id,
          title: cardA.title,
          start: futureDate,
        },
        revert: revertSpy,
      })
    })

    // Rollback revert() phải được gọi
    expect(revertSpy).toHaveBeenCalledTimes(1)

    // Hiển thị thông báo lỗi
    await waitFor(() => {
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toContain('Máy chủ lỗi 500 khi lưu hạn chót')
    })
  })
})
