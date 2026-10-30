import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { useBoardStore } from '../stores/useBoardStore'
import { BOARD_ERROR_MESSAGES } from '../constants/board.constants'
import { KanbanBoard } from '../components/KanbanBoard'
import type { Board } from '../types/board.types'
import { ApiError } from '../../../api'
import * as apiModule from '../../../api'
import * as dataModeModule from '../../../dataMode'

describe('PBI-009: Áp dụng phân quyền vào giao diện Board và Handler Store', () => {
  const TEST_WORKSPACE_ID = 'ws-test-1'

  const createMockBoard = (id: string, role?: string): Board => ({
    id,
    name: `Board ${id}`,
    workspaceId: TEST_WORKSPACE_ID,
    role: role as any,
    lists: [
      {
        id: `list-${id}-1`,
        title: 'Cần làm',
        cards: [{ id: 'card-1', title: 'Task 1' }],
      },
    ],
  })

  beforeEach(() => {
    vi.restoreAllMocks()
    useBoardStore.setState({
      boards: [],
      currentBoardId: null,
      isLoading: false,
      errorMessage: null,
      simulateListError: false,
    })
  })

  describe('1. Handler Store Guard (canBoard kiểm soát addList, renameList, deleteList)', () => {
    it('Admin: được phép thực hiện mọi thao tác thêm, đổi tên, xóa List', async () => {
      const adminBoard = createMockBoard('board-admin', 'Admin')
      useBoardStore.setState({ boards: [adminBoard], currentBoardId: adminBoard.id })
      const store = useBoardStore.getState()

      // addList
      const addRes = await store.addList(adminBoard.id, 'Đang làm')
      expect(addRes.success).toBe(true)
      expect(useBoardStore.getState().getBoardById(adminBoard.id)?.lists).toHaveLength(2)

      // renameList
      const renameRes = await store.renameList(adminBoard.id, 'list-board-admin-1', 'Đã đổi tên')
      expect(renameRes.success).toBe(true)
      expect(
        useBoardStore.getState().getBoardById(adminBoard.id)?.lists.find((l) => l.id === 'list-board-admin-1')?.title
      ).toBe('Đã đổi tên')

      // deleteList
      const deleteRes = await store.deleteList(adminBoard.id, 'list-board-admin-1')
      expect(deleteRes.success).toBe(true)
      expect(
        useBoardStore.getState().getBoardById(adminBoard.id)?.lists.find((l) => l.id === 'list-board-admin-1')
      ).toBeUndefined()
    })

    it('Member: được phép thao tác List (thêm, đổi tên, xóa List)', async () => {
      const memberBoard = createMockBoard('board-member', 'Member')
      useBoardStore.setState({ boards: [memberBoard], currentBoardId: memberBoard.id })
      const store = useBoardStore.getState()

      // addList
      const addRes = await store.addList(memberBoard.id, 'Cột mới')
      expect(addRes.success).toBe(true)
      expect(useBoardStore.getState().getBoardById(memberBoard.id)?.lists).toHaveLength(2)

      // renameList
      const renameRes = await store.renameList(memberBoard.id, 'list-board-member-1', 'Tiêu đề mới')
      expect(renameRes.success).toBe(true)

      // deleteList
      const deleteRes = await store.deleteList(memberBoard.id, 'list-board-member-1')
      expect(deleteRes.success).toBe(true)
    })

    it('Observer: bị từ chối mọi thao tác chỉnh sửa List, handler không thay đổi state', async () => {
      const observerBoard = createMockBoard('board-observer', 'Observer')
      useBoardStore.setState({ boards: [observerBoard], currentBoardId: observerBoard.id })
      const store = useBoardStore.getState()

      // addList
      const addRes = await store.addList(observerBoard.id, 'Cột trái phép')
      expect(addRes.success).toBe(false)
      expect(addRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
      expect(useBoardStore.getState().getBoardById(observerBoard.id)?.lists).toHaveLength(1)

      // renameList
      const renameRes = await store.renameList(observerBoard.id, 'list-board-observer-1', 'Hack title')
      expect(renameRes.success).toBe(false)
      expect(renameRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
      expect(
        useBoardStore.getState().getBoardById(observerBoard.id)?.lists[0].title
      ).toBe('Cần làm')

      // deleteList
      const deleteRes = await store.deleteList(observerBoard.id, 'list-board-observer-1')
      expect(deleteRes.success).toBe(false)
      expect(deleteRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
      expect(useBoardStore.getState().getBoardById(observerBoard.id)?.lists).toHaveLength(1)
    })

    it('Role không hợp lệ / Guest / OWNER / undefined: mặc định bị từ chối (default deny)', async () => {
      const invalidBoard = createMockBoard('board-invalid', 'GUEST')
      useBoardStore.setState({ boards: [invalidBoard], currentBoardId: invalidBoard.id })
      const store = useBoardStore.getState()

      const addRes = await store.addList(invalidBoard.id, 'Thử thêm')
      expect(addRes.success).toBe(false)
      expect(addRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      const renameRes = await store.renameList(invalidBoard.id, 'list-board-invalid-1', 'Thử đổi')
      expect(renameRes.success).toBe(false)
      expect(renameRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      const deleteRes = await store.deleteList(invalidBoard.id, 'list-board-invalid-1')
      expect(deleteRes.success).toBe(false)
      expect(deleteRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
    })
  })

  describe('2. UI Render Guard (KanbanBoard & KanbanColumn render theo vai trò)', () => {
    it('Admin UI: hiển thị nút thêm danh sách, nút xóa và cho phép đổi tên', () => {
      const adminBoard = createMockBoard('board-admin-ui', 'Admin')
      const html = renderToString(<KanbanBoard board={adminBoard} onBack={() => {}} />)

      // Có badge vai trò
      expect(html).toContain('Vai trò của bạn: Admin')
      // Có form/nút thêm danh sách
      expect(html).toContain('Thêm danh sách')
      // Có nút xóa danh sách
      expect(html).toContain('Xóa danh sách')
      // Có title đổi tên danh sách
      expect(html).toContain('Nhấp để đổi tên danh sách')
    })

    it('Member UI: hiển thị nút thêm danh sách, nút xóa và cho phép đổi tên', () => {
      const memberBoard = createMockBoard('board-member-ui', 'Member')
      const html = renderToString(<KanbanBoard board={memberBoard} onBack={() => {}} />)

      expect(html).toContain('Vai trò của bạn: Member')
      expect(html).toContain('Thêm danh sách')
      expect(html).toContain('Xóa danh sách')
      expect(html).toContain('Nhấp để đổi tên danh sách')
    })

    it('Observer UI: chỉ xem, ẩn hoàn toàn nút thêm danh sách, nút xóa và vô hiệu hóa đổi tên', () => {
      const observerBoard = createMockBoard('board-observer-ui', 'Observer')
      const html = renderToString(<KanbanBoard board={observerBoard} onBack={() => {}} />)

      expect(html).toContain('Vai trò của bạn: Observer')
      // KHÔNG có nút thêm danh sách
      expect(html).not.toContain('Thêm danh sách')
      // KHÔNG có nút xóa danh sách
      expect(html).not.toContain('Xóa danh sách')
      // KHÔNG có tooltip/hành động đổi tên
      expect(html).not.toContain('Nhấp để đổi tên danh sách')
    })

    it('Role không hợp lệ UI: mặc định chỉ xem, không hiển thị các nút thao tác', () => {
      const guestBoard = createMockBoard('board-guest-ui', 'Guest')
      const html = renderToString(<KanbanBoard board={guestBoard} onBack={() => {}} />)

      expect(html).not.toContain('Thêm danh sách')
      expect(html).not.toContain('Xóa danh sách')
      expect(html).not.toContain('Nhấp để đổi tên danh sách')
    })
  })

  describe('3. Rà soát nguồn quyền và cơ chế loại bỏ cache role cũ', () => {
    it('Nhóm 1: Response thiếu field role + cache trước đó là Admin → role undefined, chặn chỉnh sửa', async () => {
      const wsId = 'ws-test-missing-role'
      const boardId = 'b-missing-role'

      // Trạng thái cache trước đó có quyền Admin
      useBoardStore.setState({
        boards: [
          {
            id: boardId,
            name: 'Board Có Quyền Admin Cũ',
            workspaceId: wsId,
            role: 'Admin',
            lists: [{ id: 'list-1', title: 'Cần làm', cards: [] }],
          },
        ],
        currentBoardId: boardId,
      })

      // API trả về board nhưng hoàn toàn KHÔNG CÓ trường role trong response
      vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)
      vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
        data: [
          {
            id: boardId,
            workspaceId: wsId,
            name: 'Board Không Còn Trả Role',
            description: null,
            createdAt: new Date().toISOString(),
          },
        ],
      } as any)

      await useBoardStore.getState().fetchBoards(wsId)

      const updated = useBoardStore.getState().getBoardById(boardId)
      // Không được giữ quyền Admin cũ
      expect(updated?.role).toBeUndefined()

      // Các thao tác chỉnh sửa bị chặn hoàn toàn theo Default Deny
      const addRes = await useBoardStore.getState().addList(boardId, 'Cột mới')
      expect(addRes.success).toBe(false)
      expect(addRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      const renameRes = await useBoardStore.getState().renameList(boardId, 'list-1', 'Tên mới')
      expect(renameRes.success).toBe(false)
      expect(renameRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      const deleteRes = await useBoardStore.getState().deleteList(boardId, 'list-1')
      expect(deleteRes.success).toBe(false)
      expect(deleteRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
    })

    it('Nhóm 2: Response trả về role: null hoặc role không hợp lệ → role undefined, chặn chỉnh sửa', async () => {
      const wsId = 'ws-test-invalid-role'
      const b1 = 'b-null-role'
      const b2 = 'b-invalid-role'

      useBoardStore.setState({
        boards: [
          {
            id: b1,
            name: 'Board 1',
            workspaceId: wsId,
            role: 'Admin',
            lists: [{ id: 'l1', title: 'List 1', cards: [] }],
          },
          {
            id: b2,
            name: 'Board 2',
            workspaceId: wsId,
            role: 'Member',
            lists: [{ id: 'l2', title: 'List 2', cards: [] }],
          },
        ],
      })

      vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)
      vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
        data: [
          {
            id: b1,
            workspaceId: wsId,
            name: 'Board 1 Updated',
            description: null,
            createdAt: new Date().toISOString(),
            role: null, // role là null
          },
          {
            id: b2,
            workspaceId: wsId,
            name: 'Board 2 Updated',
            description: null,
            createdAt: new Date().toISOString(),
            role: 'UNKNOWN_ROLE', // role không hợp lệ
          },
        ],
      } as any)

      await useBoardStore.getState().fetchBoards(wsId)

      const board1 = useBoardStore.getState().getBoardById(b1)
      const board2 = useBoardStore.getState().getBoardById(b2)

      expect(board1?.role).toBeUndefined()
      expect(board2?.role).toBeUndefined()

      // Chặn thao tác
      const res1 = await useBoardStore.getState().addList(b1, 'Thêm')
      expect(res1.success).toBe(false)
      expect(res1.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      const res2 = await useBoardStore.getState().deleteList(b2, 'l2')
      expect(res2.success).toBe(false)
      expect(res2.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
    })

    it('Nhóm 3: Role đổi từ Admin/Member sang Observer → quyền mới Observer được áp dụng ngay lập tức', async () => {
      const wsId = 'ws-test-demotion'
      const boardId = 'b-demoted'

      useBoardStore.setState({
        boards: [
          {
            id: boardId,
            name: 'Board Trước Đó Là Admin',
            workspaceId: wsId,
            role: 'Admin',
            lists: [{ id: 'l-demoted', title: 'List Demoted', cards: [] }],
          },
        ],
        currentBoardId: boardId,
      })

      // API trả về vai trò mới là Observer
      vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)
      vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
        data: [
          {
            id: boardId,
            workspaceId: wsId,
            name: 'Board Trước Đó Là Admin',
            description: null,
            createdAt: new Date().toISOString(),
            role: 'Observer',
          },
        ],
      } as any)

      await useBoardStore.getState().fetchBoards(wsId)

      const updated = useBoardStore.getState().getBoardById(boardId)
      expect(updated?.role).toBe('Observer')

      // Observer không thể thêm, sửa, xóa
      const addRes = await useBoardStore.getState().addList(boardId, 'Thêm mới')
      expect(addRes.success).toBe(false)
      expect(addRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      const renameRes = await useBoardStore.getState().renameList(boardId, 'l-demoted', 'Đổi tên')
      expect(renameRes.success).toBe(false)
      expect(renameRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      const deleteRes = await useBoardStore.getState().deleteList(boardId, 'l-demoted')
      expect(deleteRes.success).toBe(false)
      expect(deleteRes.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)

      // Kiểm tra UI hiển thị chế độ chỉ xem
      const html = renderToString(<KanbanBoard board={updated!} onBack={() => {}} />)
      expect(html).toContain('Vai trò của bạn: Observer')
      expect(html).not.toContain('Thêm danh sách')
      expect(html).not.toContain('Xóa danh sách')
      expect(html).not.toContain('Nhấp để đổi tên danh sách')
    })

    it('Nhóm 4: Board trước đó có trong cache nhưng biến mất khỏi API (bị xóa membership) → không tiếp tục hiển thị Board/quyền cũ', async () => {
      const wsId = 'ws-test-removed-membership'
      const removedBoardId = 'b-membership-revoked'
      const keptBoardId = 'b-kept'

      // Cache trước đó có 2 board, user đang chọn xem board bị thu hồi quyền
      useBoardStore.setState({
        boards: [
          {
            id: removedBoardId,
            name: 'Board Đã Bị Xóa Khỏi Membership',
            workspaceId: wsId,
            role: 'Admin',
            lists: [{ id: 'l-old', title: 'Old List', cards: [] }],
          },
          {
            id: keptBoardId,
            name: 'Board Vẫn Còn Quyền',
            workspaceId: wsId,
            role: 'Member',
            lists: [],
          },
        ],
        currentBoardId: removedBoardId,
      })

      // Backend chỉ trả về board còn lại (board bị thu hồi membership không còn trong danh sách)
      vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)
      vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
        data: [
          {
            id: keptBoardId,
            workspaceId: wsId,
            name: 'Board Vẫn Còn Quyền',
            description: null,
            createdAt: new Date().toISOString(),
            role: 'Member',
          },
        ],
      } as any)

      await useBoardStore.getState().fetchBoards(wsId)

      const state = useBoardStore.getState()
      // Board bị xóa membership hoàn toàn biến mất khỏi workspace
      const boardsInWorkspace = state.getBoardsByWorkspace(wsId)
      expect(boardsInWorkspace).toHaveLength(1)
      expect(boardsInWorkspace[0].id).toBe(keptBoardId)
      expect(state.getBoardById(removedBoardId)).toBeUndefined()

      // currentBoardId bị reset về null, không giữ board đã mất quyền
      expect(state.currentBoardId).toBeNull()
    })

    it('fetchBoards khi gặp 403/404: xóa sạch boards của workspace đó khỏi state, reset currentBoardId', async () => {
      const wsId = 'ws-denied-test'
      useBoardStore.setState({
        boards: [
          {
            id: 'b-denied',
            name: 'Secret Board',
            workspaceId: wsId,
            role: 'Admin',
            lists: [],
          },
        ],
        currentBoardId: 'b-denied',
      })

      vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)
      vi.spyOn(apiModule, 'apiRequest').mockRejectedValueOnce(
        new ApiError('Forbidden', 403)
      )

      await useBoardStore.getState().fetchBoards(wsId)

      const state = useBoardStore.getState()
      expect(state.boards.filter((b) => b.workspaceId === wsId)).toHaveLength(0)
      expect(state.currentBoardId).toBeNull()
      expect(state.errorMessage).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
    })

    it('fetchBoards chống race condition: response của request cũ không ghi đè dữ liệu hay lỗi của Workspace mới', async () => {
      vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)

      let resolveOldRequest: (val: any) => void
      const oldPromise = new Promise((resolve) => {
        resolveOldRequest = resolve
      })

      let resolveNewRequest: (val: any) => void
      const newPromise = new Promise((resolve) => {
        resolveNewRequest = resolve
      })

      vi.spyOn(apiModule, 'apiRequest').mockImplementation((url: string) => {
        if (url.includes('ws-old')) {
          return oldPromise as any
        }
        return newPromise as any
      })

      const p1 = useBoardStore.getState().fetchBoards('ws-old')
      const p2 = useBoardStore.getState().fetchBoards('ws-new')

      resolveNewRequest!({
        data: [
          {
            id: 'b-new',
            workspaceId: 'ws-new',
            name: 'New WS Board',
            description: null,
            createdAt: new Date().toISOString(),
            role: 'Member',
          },
        ],
      })
      await p2

      expect(useBoardStore.getState().boards).toHaveLength(1)
      expect(useBoardStore.getState().boards[0].id).toBe('b-new')

      resolveOldRequest!(new ApiError('Forbidden', 403))
      await p1

      expect(useBoardStore.getState().boards).toHaveLength(1)
      expect(useBoardStore.getState().boards[0].id).toBe('b-new')
      expect(useBoardStore.getState().errorMessage).toBeNull()
    })
  })
})
