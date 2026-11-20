// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as apiModule from '../../../api'
import * as dataMode from '../../../dataMode'
import { KanbanBoard } from '../components/KanbanBoard'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import { useArchiveStore } from '../archive/archiveStore'

const BOARD_ID = '00000000-0000-4000-8000-000000000001'
const LIST_ID = '00000000-0000-4000-8000-000000000002'
const CARD_ID = '00000000-0000-4000-8000-000000000003'
const INITIAL_TITLE = 'Thiết kế giao diện Đăng nhập'
const patchRequest = vi.fn()

function createInitialBoard(role: Board['role'] = 'Member'): Board {
  return {
    id: BOARD_ID,
    workspaceId: 'ws-inline-edit',
    name: 'Dự án FlowBoard',
    role,
    lists: [
      {
        id: LIST_ID,
        title: 'Cần làm',
        cards: [
          {
            id: CARD_ID,
            title: INITIAL_TITLE,
          },
        ],
      },
    ],
  }
}

function LiveKanbanBoard() {
  const board = useBoardStore((state) => state.boards[0])
  if (!board) return null
  return <KanbanBoard board={board} onBack={() => {}} />
}

async function mountBoard() {
  render(<LiveKanbanBoard />)
  await waitFor(() => expect(useArchiveStore.getState().boards[BOARD_ID]?.catalogReady).toBe(true))
}

describe('PBI-023 FE: Sửa thông tin thẻ trực tiếp tại ô (Inline Edit) & Tương tác Kéo-Thả 012', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    useArchiveStore.setState({ boards: {} })
    patchRequest.mockReset().mockRejectedValue(new Error('Unexpected card PATCH'))
    vi.spyOn(apiModule, 'apiRequest').mockImplementation(async (path, init, options) => {
      const method = init?.method ?? 'GET'
      const url = new URL(path, 'http://localhost')
      if (method === 'GET' && url.pathname === `/api/boards/${BOARD_ID}/labels`) {
        return { data: [] }
      }
      if (method === 'GET' && url.pathname === `/api/boards/${BOARD_ID}/archived`) {
        return { data: { cards: [], lists: [] } }
      }
      if (method === 'GET' && url.pathname === `/api/boards/${BOARD_ID}/cards`) {
        expect(url.searchParams.get('archived')).toBe('false')
        expect(url.searchParams.get('groupBy')).toBe('list')
        const initial = createInitialBoard()
        return { data: { lists: [{ id: LIST_ID, title: initial.lists[0].title, position: 0 }], nextOffset: null,
          cards: [{ ...initial.lists[0].cards[0], position: 'a0', listId: LIST_ID, listTitle: initial.lists[0].title,
            dueDate: null, labels: [], assignees: [] }],
        } }
      }
      if (method === 'PATCH' && url.pathname === `/api/cards/${CARD_ID}`) return patchRequest(path, init, options)
      throw new Error(`Unexpected test request: ${method} ${path}`)
    })
    useBoardStore.setState({
      boards: [createInitialBoard('Member')],
      currentBoardId: BOARD_ID,
      isLoading: false,
      errorMessage: null,
      simulateCardError: false,
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('Scenario 1: Kích hoạt chế độ sửa tiêu đề thẻ bằng double click, điền sẵn tên hiện tại và tự động focus', async () => {
    await mountBoard()

    const titleEl = screen.getByText(INITIAL_TITLE)
    fireEvent.doubleClick(titleEl)

    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` }) as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.value).toBe(INITIAL_TITLE)
    expect(document.activeElement).toBe(input)
  })

  it('Scenario 2: Kích hoạt chế độ sửa tiêu đề thẻ bằng biểu tượng bút chì, điền sẵn tên hiện tại và tự động focus', async () => {
    await mountBoard()

    const editBtn = screen.getByRole('button', { name: `Chỉnh sửa tiêu đề thẻ ${INITIAL_TITLE}` })
    fireEvent.click(editBtn)

    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` }) as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.value).toBe(INITIAL_TITLE)
    expect(document.activeElement).toBe(input)
  })

  it('Scenario 3: Lưu tiêu đề thẻ mới bằng cách nhấn Enter, đóng ô nhập và không gửi 2 request khi Enter làm mất focus (blur)', async () => {
    const apiSpy = patchRequest.mockResolvedValue({
      data: {
        id: CARD_ID,
        listId: LIST_ID,
        title: 'Thiết kế UI đăng nhập',
        position: 'a0',
        createdAt: '2026-11-03T00:00:00.000Z',
        updatedAt: '2026-11-03T00:01:00.000Z',
      },
    })

    await mountBoard()

    fireEvent.doubleClick(screen.getByText(INITIAL_TITLE))
    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })

    fireEvent.change(input, { target: { value: 'Thiết kế UI đăng nhập' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
      // Mô phỏng trình duyệt phát thêm sự kiện blur khi nhấn Enter / đóng input
      fireEvent.blur(input)
    })

    expect(apiSpy).toHaveBeenCalledTimes(1)
    expect(apiSpy).toHaveBeenCalledWith(
      `/api/cards/${CARD_ID}`,
      expect.objectContaining({
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Thiết kế UI đăng nhập' }),
      }),
      expect.any(Object),
    )

    expect(screen.queryByRole('textbox', { name: /Đổi tiêu đề thẻ/ })).toBeNull()
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeTruthy()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].title).toBe('Thiết kế UI đăng nhập')
  })

  it('Scenario 4: Lưu tiêu đề thẻ mới bằng cách click chuột ra ngoài (blur)', async () => {
    const apiSpy = patchRequest.mockResolvedValue({
      data: {
        id: CARD_ID,
        listId: LIST_ID,
        title: 'Thiết kế UI đăng nhập',
        position: 'a0',
        createdAt: '2026-11-03T00:00:00.000Z',
        updatedAt: '2026-11-03T00:01:00.000Z',
      },
    })

    await mountBoard()

    fireEvent.click(screen.getByRole('button', { name: `Chỉnh sửa tiêu đề thẻ ${INITIAL_TITLE}` }))
    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })

    fireEvent.change(input, { target: { value: 'Thiết kế UI đăng nhập' } })
    await act(async () => {
      fireEvent.blur(input)
    })

    expect(apiSpy).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('textbox', { name: /Đổi tiêu đề thẻ/ })).toBeNull()
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeTruthy()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].title).toBe('Thiết kế UI đăng nhập')
  })

  it('Scenario 5: Không lưu khi nhấn Esc, hủy bản nháp và không gọi API', async () => {
    const apiSpy = patchRequest

    await mountBoard()

    fireEvent.doubleClick(screen.getByText(INITIAL_TITLE))
    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })

    fireEvent.change(input, { target: { value: 'Tiêu đề nháp' } })
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
    fireEvent.blur(input)

    expect(apiSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: /Đổi tiêu đề thẻ/ })).toBeNull()
    expect(screen.getByText(INITIAL_TITLE)).toBeTruthy()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].title).toBe(INITIAL_TITLE)
  })

  it('Scenario 6: Thất bại khi tiêu đề thẻ mới để trống — hiện lỗi, giữ ô nhập và không gọi API', async () => {
    const apiSpy = patchRequest

    await mountBoard()

    fireEvent.doubleClick(screen.getByText(INITIAL_TITLE))
    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })

    fireEvent.change(input, { target: { value: '' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    })

    expect(screen.getByRole('alert').textContent).toBe('Tiêu đề thẻ không được để trống')
    expect(screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })).toBeTruthy()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].title).toBe(INITIAL_TITLE)
    expect(apiSpy).not.toHaveBeenCalled()
  })

  it('Scenario 7: Thất bại khi tiêu đề thẻ mới chỉ chứa khoảng trắng — hiện lỗi, giữ ô nhập và không gọi API', async () => {
    const apiSpy = patchRequest

    await mountBoard()

    fireEvent.doubleClick(screen.getByText(INITIAL_TITLE))
    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })

    fireEvent.change(input, { target: { value: '   ' } })
    await act(async () => {
      fireEvent.blur(input)
    })

    expect(screen.getByRole('alert').textContent).toBe(
      'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng',
    )
    expect(screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })).toBeTruthy()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].title).toBe(INITIAL_TITLE)
    expect(apiSpy).not.toHaveBeenCalled()
  })

  it('Khi API trả lỗi: giữ tiêu đề đã lưu trong store, giữ nội dung đang nhập trong ô textbox và hiện lỗi để thử lại', async () => {
    const apiSpy = patchRequest
      .mockRejectedValueOnce(
        new apiModule.ApiError('Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.', 500),
      )
      .mockResolvedValueOnce({
        data: {
          id: CARD_ID,
          listId: LIST_ID,
          title: 'Tiêu đề thử lại thành công',
          position: 'a0',
          createdAt: '2026-11-03T00:00:00.000Z',
          updatedAt: '2026-11-03T00:02:00.000Z',
        },
      })

    await mountBoard()

    fireEvent.doubleClick(screen.getByText(INITIAL_TITLE))
    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` }) as HTMLInputElement

    fireEvent.change(input, { target: { value: 'Tiêu đề thử lại thành công' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    })

    // Lần 1 thất bại: giữ tiêu đề cũ trong store, giữ nội dung đang nhập và hiện alert lỗi
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].title).toBe(INITIAL_TITLE)
    expect(input.value).toBe('Tiêu đề thử lại thành công')
    expect(screen.getByRole('alert').textContent).toBe(
      'Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.',
    )

    // Lần 2 người dùng nhấn Enter thử lại -> thành công, đóng ô nhập
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    })

    expect(apiSpy).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('textbox', { name: /Đổi tiêu đề thẻ/ })).toBeNull()
    expect(screen.getByText('Tiêu đề thử lại thành công')).toBeTruthy()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].title).toBe('Tiêu đề thử lại thành công')
  })

  it('Phân quyền card:update: Observer không thấy biểu tượng bút chì và double click không mở ô sửa', async () => {
    useBoardStore.setState({
      boards: [createInitialBoard('Observer')],
    })

    await mountBoard()

    expect(screen.queryByRole('button', { name: /Chỉnh sửa tiêu đề thẻ/ })).toBeNull()
    fireEvent.doubleClick(screen.getByText(INITIAL_TITLE))
    expect(screen.queryByRole('textbox', { name: /Đổi tiêu đề thẻ/ })).toBeNull()
  })

  it('Tương tác với Kéo-Thả PBI-012: khóa kéo thẻ (isCardEditing) khi đang mở ô sửa và khôi phục khi đóng', async () => {
    await mountBoard()

    // Chờ controller sẵn sàng cho phép kéo thẻ
    const draggableCard = await screen.findByRole('listitem', { name: `Di chuyển thẻ ${INITIAL_TITLE}` })
    expect(draggableCard).toBeTruthy()

    // Bắt đầu sửa tiêu đề thẻ -> khóa kéo thẻ ngay lập tức
    fireEvent.doubleClick(screen.getByText(INITIAL_TITLE))
    expect(screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })).toBeTruthy()
    expect(screen.queryByRole('listitem', { name: `Di chuyển thẻ ${INITIAL_TITLE}` })).toBeNull()

    // Nhấn Escape đóng ô sửa -> khôi phục khả năng kéo thẻ
    const input = screen.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${INITIAL_TITLE}` })
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })

    await waitFor(() => {
      expect(screen.getByRole('listitem', { name: `Di chuyển thẻ ${INITIAL_TITLE}` })).toBeTruthy()
    })
  })

  it('Tương tác với Kéo-Thả PBI-012: thả thẻ xong không vô tình mở ô sửa khi phát sự kiện click/doubleClick ngay sau khi kéo', async () => {
    await mountBoard()

    const draggableCard = await screen.findByRole('listitem', { name: `Di chuyển thẻ ${INITIAL_TITLE}` })
    const titleSpan = draggableCard.querySelector('[data-card-title]')!
    draggableCard.focus()

    // Bắt đầu gesture kéo bằng bàn phím (Space) rồi kết thúc kéo (Escape trên document) để kích hoạt suppressClickUntil
    fireEvent.keyDown(draggableCard, { code: 'Space', key: ' ' })
    await waitFor(() => expect(draggableCard.getAttribute('data-dragging')).toBe('true'))
    fireEvent.keyDown(document, { code: 'Escape', key: 'Escape' })
    await waitFor(() => expect(draggableCard.getAttribute('data-dragging')).toBe('false'))

    // Sự kiện click / doubleClick phát sinh ngay sau khi thả thẻ phải bị chặn, không mở ô sửa
    fireEvent.click(titleSpan)
    fireEvent.doubleClick(titleSpan)
    expect(screen.queryByRole('textbox', { name: /Đổi tiêu đề thẻ/ })).toBeNull()
  })
})
