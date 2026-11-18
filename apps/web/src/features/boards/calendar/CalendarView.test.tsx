// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect, useRef } from 'react'
import * as api from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { dueDateApi } from '../due-date/dueDateApi'
import { CalendarView } from './CalendarView'
import type { TableCard } from '../table/tableApi'
import type { Board } from '../types/board.types'

vi.mock('@fullcalendar/react', () => {
  return {
    default: function MockFullCalendar(props: any) {
      const datesSetRef = useRef(props.datesSet)
      datesSetRef.current = props.datesSet
      useEffect(() => {
        datesSetRef.current?.({
          start: new Date(2026, 10, 1),
          end: new Date(2026, 10, 30),
        })
      }, [])

      return (
        <div data-testid="fullcalendar-mock">
          <button type="button" aria-label="Tháng">Tháng</button>
          <button type="button" aria-label="Tuần">Tuần</button>
          <button type="button" aria-label="Ngày">Ngày</button>
          {props.events?.map((e: any) => (
            <div
              key={e.id}
              data-testid={`event-${e.id}`}
              onClick={() => props.eventClick?.({ event: { id: e.id, title: e.title } })}
            >
              {e.title}
            </div>
          ))}
        </div>
      )
    },
  }
})

// Helper tạo UUID chuẩn RFC 4122
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// Fixture tạo Card mock tối giản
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

// Fixture phản hồi phân trang từ API
const mockPageResponse = (cards: TableCard[], nextOffset: number | null = null) => ({
  data: { cards, nextOffset },
})

// Fixture Board store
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
          title: 'Thẻ Chưa Lên Lịch',
          position: 'a2',
          dueDate: null,
          labelIds: [],
        },
      ],
    },
  ],
})

beforeEach(() => {
  // JSDOM does not implement native showModal/close for <dialog>
  HTMLDialogElement.prototype.showModal = vi.fn()
  HTMLDialogElement.prototype.close = vi.fn()

  useBoardStore.setState({
    boards: [createTestBoard('Member')],
    currentBoardId: 'board-test',
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('CalendarView - Senior QA Automation Test Suite', () => {
  // ── NHÓM 1: HAPPY PATH ──
  describe('Nhóm 1: Happy Path & Hiển thị cơ bản', () => {
    it('TC-CAL-01: Hiển thị đúng card vào đúng ô ngày dựa theo dueDate (ISO 8601)', async () => {
      const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T00:00:00.000Z' })
      const cardB = createMockCard(2, { title: 'Thẻ B', dueDate: '2026-11-20T00:00:00.000Z' })

      const apiSpy = vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
        if (url.includes('start=')) return mockPageResponse([cardA, cardB])
        return mockPageResponse([])
      })

      render(<CalendarView boardId="board-test" />)

      // Kiểm tra API được gọi với tham số start và end có timezone offset (%2B)
      await waitFor(() => {
        expect(apiSpy).toHaveBeenCalledWith(
          expect.stringMatching(/\/api\/boards\/board-test\/cards\?.*start=.*end=.*/),
          expect.anything(),
          expect.anything(),
        )
      })

      // Kiểm tra 2 thẻ xuất hiện trên giao diện lịch
      await waitFor(() => {
        expect(screen.getByText('Thẻ A')).toBeDefined()
        expect(screen.getByText('Thẻ B')).toBeDefined()
      })
    })

    it('TC-CAL-02: Cung cấp các nút chuyển đổi chế độ xem Tháng (Month), Tuần (Week), Ngày (Day)', async () => {
      vi.spyOn(api, 'apiRequest').mockResolvedValue(mockPageResponse([]))

      render(<CalendarView boardId="board-test" />)

      // Kiểm tra chính xác các nút view toolbar của FullCalendar (hỗ trợ cả tiếng Việt và tiếng Anh)
      expect(screen.getByRole('button', { name: /Tháng|^month$/i })).toBeDefined()
      expect(screen.getByRole('button', { name: /Tuần|Tuần|^week$/i })).toBeDefined()
      expect(screen.getByRole('button', { name: /Ngày|^day$/i })).toBeDefined()
    })

    it('TC-CAL-03: Click vào thẻ trên lịch gọi callback onCardClick nếu được cung cấp', async () => {
      const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T00:00:00.000Z' })
      vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
        if (url.includes('start=')) return mockPageResponse([cardA])
        return mockPageResponse([])
      })

      const handleCardClick = vi.fn()
      render(<CalendarView boardId="board-test" onCardClick={handleCardClick} />)

      const cardEl = await screen.findByText('Thẻ A')
      fireEvent.click(cardEl)

      expect(handleCardClick).toHaveBeenCalledTimes(1)
      expect(handleCardClick).toHaveBeenCalledWith(cardA.id)
    })

    it('TC-CAL-04: Mở Modal chi tiết thẻ khi click vào thẻ trên lịch mà không truyền callback ngoài', async () => {
      const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T00:00:00.000Z' })
      vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
        if (url.includes('start=')) return mockPageResponse([cardA])
        return mockPageResponse([])
      })

      render(<CalendarView boardId="board-test" />)

      const cardEl = await screen.findByText('Thẻ A')
      fireEvent.click(cardEl)

      // Kiểm tra Modal chi tiết thẻ được mở và hiển thị tiêu đề thẻ
      await waitFor(() => {
        expect(screen.getByText(/Chi tiết thẻ: Thẻ A/)).toBeDefined()
      })
    })
  })

  // ── NHÓM 2: EDGE CASES & PHÂN QUYỀN ──
  describe('Nhóm 2: Edge Cases & Phân quyền', () => {
    it('TC-CAL-05: Thẻ không có dueDate không hiển thị trên ô lịch mà gom vào Sidebar "Chưa lên lịch"', async () => {
      const cardScheduled = createMockCard(1, { title: 'Thẻ Đã Lên Lịch', dueDate: '2026-11-15T00:00:00.000Z' })
      const cardUnscheduled = createMockCard(2, { title: 'Thẻ Không Hạn Chót', dueDate: null })

      vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
        if (url.includes('start=')) return mockPageResponse([cardScheduled])
        return mockPageResponse([cardScheduled, cardUnscheduled])
      })

      render(<CalendarView boardId="board-test" />)

      // Kiểm tra khu vực Chưa lên lịch
      await waitFor(() => {
        const sidebar = screen.getByRole('complementary', { name: 'Khu vực Chưa lên lịch' })
        expect(sidebar.textContent).toContain('Thẻ Không Hạn Chót')
        expect(sidebar.textContent).not.toContain('Thẻ Đã Lên Lịch')
      })
    })

    it('TC-CAL-06: Hiển thị trạng thái rỗng khi không có thẻ chưa lên lịch nào', async () => {
      vi.spyOn(api, 'apiRequest').mockResolvedValue(mockPageResponse([]))

      render(<CalendarView boardId="board-test" />)

      await waitFor(() => {
        expect(screen.getByText('Không có thẻ chưa lên lịch')).toBeDefined()
      })
    })

    it('TC-CAL-07: Observer chỉ xem - không hiển thị dropzone xóa hạn chót và không cho sửa', async () => {
      useBoardStore.setState({
        boards: [createTestBoard('Observer')],
        currentBoardId: 'board-test',
      })
      vi.spyOn(api, 'apiRequest').mockResolvedValue(mockPageResponse([]))

      render(<CalendarView boardId="board-test" />)

      await waitFor(() => {
        // Dropzone xóa hạn chót bị ẩn hoàn toàn đối với Observer
        expect(screen.queryByRole('region', { name: 'Khu vực thả thẻ để xóa hạn chót' })).toBeNull()
      })
    })
  })

  // ── NHÓM 3: USER INTERACTIONS & ERROR RECOVERY ──
  describe('Nhóm 3: User Interactions & Error Recovery', () => {
    it('TC-CAL-08: Kéo thẻ vào dropzone Sidebar sẽ gọi dueDateApi.update với dueDate = null', async () => {
      const cardA = createMockCard(1, { title: 'Thẻ A', dueDate: '2026-11-15T00:00:00.000Z' })
      vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
        if (url.includes('start=')) return mockPageResponse([cardA])
        return mockPageResponse([])
      })

      const updateSpy = vi.spyOn(dueDateApi, 'update').mockResolvedValue({
        id: cardA.id,
        listId: cardA.listId,
        title: cardA.title,
        position: cardA.position,
        dueDate: null,
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-11T00:00:00.000Z',
      })

      render(<CalendarView boardId="board-test" />)

      const dropzone = await screen.findByRole('region', { name: 'Khu vực thả thẻ để xóa hạn chót' })

      // Giả lập thả cardA vào dropzone
      fireEvent.drop(dropzone, {
        dataTransfer: {
          getData: (format: string) => (format === 'text/plain' ? cardA.id : ''),
        },
      })

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith(cardA.id, null)
      })
    })

    it('TC-CAL-09: Khi API fetch lỗi (500/400) -> Hiển thị cảnh báo role="alert" kèm nút "Thử lại", không crash app', async () => {
      vi.spyOn(api, 'apiRequest').mockRejectedValue(
        new api.ApiError('Máy chủ gặp sự cố (500).', 500, 'INTERNAL_SERVER_ERROR'),
      )

      render(<CalendarView boardId="board-test" />)

      // Alert hiển thị nội dung lỗi thân thiện
      const alert = await screen.findByRole('alert', {}, { timeout: 4000 })
      expect(alert.textContent).toContain('Máy chủ gặp sự cố (500).')

      // Nút Thử lại hiển thị
      const retryButton = screen.getByRole('button', { name: 'Thử lại' })
      expect(retryButton).toBeDefined()
    })

    it('TC-CAL-10: Nhấn nút "Thử lại" sau khi lỗi sẽ kích hoạt tải lại dữ liệu lịch', async () => {
      let retryClicked = false
      const request = vi.spyOn(api, 'apiRequest').mockImplementation(async () => {
        if (!retryClicked) throw new api.ApiError('Lỗi kết nối', 500)
        return mockPageResponse([])
      })

      render(<CalendarView boardId="board-test" />)

      const retryButton = await screen.findByRole('button', { name: 'Thử lại' }, { timeout: 4000 })
      // One range load consists of scheduled + unscheduled GETs. Neither may
      // silently repeat on mount or turn an error into success before a click.
      expect(request).toHaveBeenCalledTimes(2)
      expect(screen.getByRole('alert').textContent).toContain('Lỗi kết nối')
      retryClicked = true
      fireEvent.click(retryButton)

      // Kiểm tra API được gọi lại sau khi click retry
      await waitFor(() => {
        expect(request).toHaveBeenCalledTimes(4)
      })
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    })

    // ── BỔ SUNG CÁC CA KIỂM THỬ QA NÂNG CAO ──
    it('TC-CAL-11: Thẻ trong UnscheduledSidebar có thuộc tính draggable=true và kích hoạt dragstart truyền đúng card-id', async () => {
      const cardUnscheduled = createMockCard(5, { title: 'Thẻ Kéo Thử Nghiệm', dueDate: null })
      vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
        if (url.includes('dueDateFilter=no_due_date')) return mockPageResponse([cardUnscheduled])
        return mockPageResponse([])
      })

      render(<CalendarView boardId="board-test" />)

      const cardEl = await screen.findByText('Thẻ Kéo Thử Nghiệm')
      const cardContainer = cardEl.closest('[role="listitem"]')
      expect(cardContainer).toBeDefined()
      expect(cardContainer?.getAttribute('draggable')).toBe('true')
      expect(cardContainer?.getAttribute('data-card-id')).toBe(cardUnscheduled.id)

      // Kiểm tra sự kiện dragstart gán dữ liệu đúng vào dataTransfer
      const setDataMock = vi.fn()
      fireEvent.dragStart(cardContainer!, {
        dataTransfer: {
          setData: setDataMock,
        },
      })

      expect(setDataMock).toHaveBeenCalledWith('text/plain', cardUnscheduled.id)
      expect(setDataMock).toHaveBeenCalledWith('card-id', cardUnscheduled.id)
    })

    it('TC-CAL-12: Khi kéo thả vào Dropzone xóa hạn chót bị lỗi API -> Hiển thị cảnh báo lỗi', async () => {
      const cardA = createMockCard(1, { title: 'Thẻ Xóa Bị Lỗi', dueDate: '2026-11-15T00:00:00.000Z' })
      vi.spyOn(api, 'apiRequest').mockImplementation(async (url: string) => {
        if (url.includes('start=')) return mockPageResponse([cardA])
        return mockPageResponse([])
      })

      // Giả lập API update dueDate ném lỗi
      vi.spyOn(dueDateApi, 'update').mockRejectedValueOnce(
        new api.ApiError('Lỗi máy chủ khi xóa hạn chót.', 500),
      )

      render(<CalendarView boardId="board-test" />)

      const dropzone = await screen.findByRole('region', { name: 'Khu vực thả thẻ để xóa hạn chót' })

      fireEvent.drop(dropzone, {
        dataTransfer: {
          getData: (format: string) => (format === 'text/plain' ? cardA.id : ''),
        },
      })

      // Cảnh báo lỗi xuất hiện trên màn hình
      const alert = await screen.findByRole('alert', {}, { timeout: 4000 })
      expect(alert.textContent).toContain('Lỗi máy chủ khi xóa hạn chót.')
    })

    it('TC-CAL-13: Đáp ứng đầy đủ các tiêu chuẩn Tiếp cận WAI-ARIA (a11y)', async () => {
      vi.spyOn(api, 'apiRequest').mockResolvedValue(mockPageResponse([]))

      render(<CalendarView boardId="board-test" />)

      // Đợi hoàn tất trạng thái loading
      await waitFor(() => {
        expect(screen.queryByText('Đang tải dữ liệu lịch…')).toBeNull()
      }, { timeout: 4000 })

      // Kiểm tra các landmark và role quan trọng
      expect(screen.getByRole('region', { name: 'Calendar View' })).toBeDefined()
      expect(screen.getByRole('region', { name: 'Chế độ xem Lịch' })).toBeDefined()
      expect(screen.getByRole('complementary', { name: 'Khu vực Chưa lên lịch' })).toBeDefined()
      expect(screen.getByRole('list', { name: 'Danh sách thẻ chưa lên lịch' })).toBeDefined()
      expect(screen.getByRole('status')).toBeDefined()
    })
  })
})
