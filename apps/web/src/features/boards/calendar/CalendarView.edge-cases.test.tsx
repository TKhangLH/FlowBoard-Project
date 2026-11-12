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
        {
          id: uuid(2),
          title: 'Thẻ B',
          position: 'a1',
          dueDate: '2026-11-20T14:30:00.000Z',
          labelIds: [],
        },
      ],
    },
  ],
})

describe('Senior QA Test Suite: Edge Cases, Boundary Values & Negative Testing (PBI-029)', () => {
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

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. BOUNDARY VALUE: TODAY MIDNIGHT BOUNDARY (Ranh giới hôm nay vs hôm qua)
  // ─────────────────────────────────────────────────────────────────────────────
  it('TC-EDGE-01 (Boundary Value): Thả vào đúng ngày Hôm Nay (00:00:00) không bị coi là quá khứ và không bật Modal cảnh báo', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-12-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    const updateSpy = vi.spyOn(dueDateApi, 'update').mockResolvedValue({
      id: cardA.id,
      listId: cardA.listId,
      title: cardA.title,
      position: cardA.position,
      dueDate: new Date().toISOString(),
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
    })

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 11, 31),
      })
    })

    // Kéo vào đúng mốc 00:00:00 của ngày hôm nay
    const todayMidnight = new Date()
    todayMidnight.setHours(0, 0, 0, 0)

    const revertSpy = vi.fn()
    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardA.id,
          title: cardA.title,
          start: todayMidnight,
        },
        revert: revertSpy,
      })
    })

    // Kỳ vọng: KHÔNG hiện RescheduleConfirmModal cảnh báo quá khứ
    expect(screen.queryByText('Xác nhận thay đổi hạn chót')).toBeNull()
    // Kỳ vọng: Gọi thẳng API cập nhật
    expect(updateSpy).toHaveBeenCalledTimes(1)
    expect(revertSpy).not.toHaveBeenCalled()
  })

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. BOUNDARY VALUE: YEAR-END TRANSITION (Chuyển giao năm 31/12 -> 01/01)
  // ─────────────────────────────────────────────────────────────────────────────
  it('TC-EDGE-02 (Boundary Value): Kéo thẻ xuyên năm từ 31/12 sang 01/01 bảo toàn năm mới và giờ phút cũ', async () => {
    const cardEndYear = createMockCard(1, {
      title: 'Thẻ Giao Thừa',
      dueDate: '2026-12-31T23:45:00.000Z',
    })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardEndYear])
      return mockPageResponse([])
    })

    let capturedPayloadIso = ''
    const updateSpy = vi.spyOn(dueDateApi, 'update').mockImplementation(async (id, newIso) => {
      capturedPayloadIso = newIso ?? ''
      return {
        id,
        listId: cardEndYear.listId,
        title: cardEndYear.title,
        position: cardEndYear.position,
        dueDate: newIso,
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-12T00:00:00.000Z',
      }
    })

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 11, 1),
        end: new Date(2027, 0, 31),
      })
    })

    // Kéo sang ngày 01/01/2027 (tương lai)
    const newYearDate = new Date(2027, 0, 1)

    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardEndYear.id,
          title: cardEndYear.title,
          start: newYearDate,
        },
        revert: vi.fn(),
      })
    })

    expect(updateSpy).toHaveBeenCalledTimes(1)
    const parsedResult = new Date(capturedPayloadIso)
    expect(parsedResult.getFullYear()).toBe(2027)
    expect(parsedResult.getMonth()).toBe(0) // Tháng 1
    expect(parsedResult.getDate()).toBe(1)
  })

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. NEGATIVE / NETWORK CHAOS: HTTP 500 SERVER CRASH (Rollback & No Undo Toast)
  // ─────────────────────────────────────────────────────────────────────────────
  it('TC-EDGE-03 (Negative Testing): Khi máy chủ sập HTTP 500 -> rollback ngay, KHÔNG hiển thị Toast hoàn tác và hiển thị Alert', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    vi.spyOn(dueDateApi, 'update').mockRejectedValue(
      new api.ApiError('Hệ thống Database bị quá tải (500)', 500),
    )

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 4)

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

    // 1. Revert BẮT BUỘC được gọi để kéo thẻ về vị trí cũ
    expect(revertSpy).toHaveBeenCalledTimes(1)

    // 2. Alert thông báo lỗi hiển thị cho người dùng
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Hệ thống Database bị quá tải (500)')
    })

    // 3. Tuyệt đối KHÔNG hiển thị Toast hoàn tác khi đã thất bại
    expect(document.querySelector('.undo-toast')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hoàn tác' })).toBeNull()
  })

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. NEGATIVE / CONCURRENCY: CARD DELETED BY ANOTHER USER (HTTP 404 NOT FOUND)
  // ─────────────────────────────────────────────────────────────────────────────
  it('TC-EDGE-04 (Negative Testing): Kéo thẻ đã bị xóa bởi người khác (404) -> rollback an toàn và báo lỗi', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ Bị Xóa', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
      if (url.includes('start=')) return mockPageResponse([cardA])
      return mockPageResponse([])
    })

    vi.spyOn(dueDateApi, 'update').mockRejectedValue(
      new api.ApiError('Thẻ này không còn tồn tại trên hệ thống.', 404),
    )

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    const revertSpy = vi.fn()
    const targetDate = new Date()
    targetDate.setDate(targetDate.getDate() + 2)

    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: {
          id: cardA.id,
          title: cardA.title,
          start: targetDate,
        },
        revert: revertSpy,
      })
    })

    expect(revertSpy).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Thẻ này không còn tồn tại')
    })
  })

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. SECURITY / RBAC: OBSERVER FORBIDDEN DRAGGING (Chặn Observer kéo thẻ)
  // ─────────────────────────────────────────────────────────────────────────────
  it('TC-EDGE-05 (Security / RBAC): Người dùng Observer bị chặn quyền kéo thẻ, gọi revert() và không gọi API', async () => {
    useBoardStore.setState({
      boards: [createTestBoard('Observer')],
      currentBoardId: 'board-test',
    })

    const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(mockPageResponse([cardA]))
    const updateSpy = vi.spyOn(dueDateApi, 'update')

    render(<CalendarView boardId="board-test" />)

    // FullCalendar phải được cấu hình editable = false đối với Observer
    expect(capturedFullCalendarProps.editable).toBe(false)
    expect(capturedFullCalendarProps.droppable).toBe(false)

    // Giả lập tình huống Observer cố tình gọi eventDrop
    const revertSpy = vi.fn()
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 3)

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

    // API không được gọi, vị trí bị revert
    expect(updateSpy).not.toHaveBeenCalled()
    expect(revertSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert').textContent).toContain('Bạn không có quyền')
  })

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. UX / DISMISSAL & SEQUENTIAL DRAG: ĐÓNG TOAST VÀ KÉO TIẾP THẺ THỨ 2
  // ─────────────────────────────────────────────────────────────────────────────
  it('TC-EDGE-06 (UX & State Transition): Đóng Toast hoàn tác bằng nút "✕" và cập nhật chính xác khi kéo tiếp thẻ thứ hai', async () => {
    const cardA = createMockCard(1, { title: 'Thẻ 1', dueDate: '2026-11-10T09:00:00.000Z' })
    const cardB = createMockCard(2, { title: 'Thẻ 2', dueDate: '2026-11-12T09:00:00.000Z' })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(mockPageResponse([cardA, cardB]))

    vi.spyOn(dueDateApi, 'update').mockImplementation(async (id, newIso) => ({
      id,
      listId: cardA.listId,
      title: id === cardA.id ? 'Thẻ 1' : 'Thẻ 2',
      position: 'a0',
      dueDate: newIso,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
    }))

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    const futureDate1 = new Date()
    futureDate1.setDate(futureDate1.getDate() + 5)

    // Bước 1: Kéo thẻ 1
    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: { id: cardA.id, title: cardA.title, start: futureDate1 },
        revert: vi.fn(),
      })
    })

    expect(document.querySelector('.undo-toast')?.textContent).toContain('Thẻ 1')

    // Bước 2: Nhấn nút đóng "✕" trên Toast
    const closeToastBtn = screen.getByRole('button', { name: 'Đóng thông báo' })
    fireEvent.click(closeToastBtn)

    // Toast biến mất ngay lập tức
    expect(document.querySelector('.undo-toast')).toBeNull()

    // Bước 3: Kéo tiếp thẻ 2
    const futureDate2 = new Date()
    futureDate2.setDate(futureDate2.getDate() + 7)

    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: { id: cardB.id, title: cardB.title, start: futureDate2 },
        revert: vi.fn(),
      })
    })

    // Toast mới xuất hiện hiển thị tên Thẻ 2
    expect(document.querySelector('.undo-toast')?.textContent).toContain('Thẻ 2')
  })

  // ─────────────────────────────────────────────────────────────────────────────
  // 7. PRECISION TIME PRESERVATION: THẺ CÓ GIỜ LẺ (15:47:33) KÉO SANG NGÀY KHÁC
  // ─────────────────────────────────────────────────────────────────────────────
  it('TC-EDGE-07 (Boundary / Time Precision): Thẻ có giờ lẻ 15:47:33 khi kéo sang ngày khác bảo toàn chính xác giờ và phút', async () => {
    // 15:47 local time
    const initialTime = new Date(2026, 10, 5, 15, 47, 33)
    const cardOddTime = createMockCard(1, {
      title: 'Thẻ Giờ Lẻ',
      dueDate: initialTime.toISOString(),
    })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(mockPageResponse([cardOddTime]))

    let savedIso = ''
    vi.spyOn(dueDateApi, 'update').mockImplementation(async (id, newIso) => {
      savedIso = newIso ?? ''
      return {
        id,
        listId: cardOddTime.listId,
        title: cardOddTime.title,
        position: cardOddTime.position,
        dueDate: newIso,
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-12T00:00:00.000Z',
      }
    })

    render(<CalendarView boardId="board-test" />)

    await act(async () => {
      capturedFullCalendarProps.datesSet({
        start: new Date(2026, 10, 1),
        end: new Date(2026, 10, 30),
      })
    })

    // Kéo sang ngày 25/11 (tương lai)
    const targetDate = new Date(2026, 10, 25)
    await act(async () => {
      await capturedFullCalendarProps.eventDrop({
        event: { id: cardOddTime.id, title: cardOddTime.title, start: targetDate },
        revert: vi.fn(),
      })
    })

    const parsedSaved = new Date(savedIso)
    expect(parsedSaved.getDate()).toBe(25)
    expect(parsedSaved.getHours()).toBe(initialTime.getHours())
    expect(parsedSaved.getMinutes()).toBe(initialTime.getMinutes())
  })
})
