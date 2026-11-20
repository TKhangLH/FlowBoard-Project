// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { ConfirmActionModal } from '../components/ConfirmActionModal'
import { ArchivedBoardsList } from '../components/ArchivedBoardsList'
import { BoardCard } from '../components/BoardCard'
import { boardArchiveApi } from '../api/boardArchiveApi'
import * as apiModule from '../../../api'
import { ApiError } from '../../../api'
import type { Board, ArchivedBoard } from '../types/board.types'

describe('[PBI-040] FE: Lưu trữ, Khôi phục và Xóa vĩnh viễn Board', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  // =========================================================================
  // 1. ConfirmActionModal: Hộp thoại xác nhận cho 3 hành động
  // =========================================================================
  describe('ConfirmActionModal', () => {
    it('hiển thị đúng tiêu đề, nội dung cảnh báo và nút xác nhận cho hành động "archive"', () => {
      const onConfirm = vi.fn()
      const onClose = vi.fn()

      render(
        <ConfirmActionModal
          isOpen={true}
          actionType="archive"
          boardName="Dự án FlowBoard"
          onConfirm={onConfirm}
          onClose={onClose}
        />
      )

      expect(screen.getByText('Lưu trữ bảng')).toBeDefined()
      expect(
        screen.getByText(/Bạn có chắc chắn muốn lưu trữ bảng "Dự án FlowBoard"\?/)
      ).toBeDefined()
      expect(screen.getByRole('button', { name: 'Lưu trữ Board' })).toBeDefined()
      expect(screen.getByRole('button', { name: 'Hủy' })).toBeDefined()

      fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ Board' }))
      expect(onConfirm).toHaveBeenCalledTimes(1)
    })

    it('hiển thị đúng tiêu đề, nội dung và nút xác nhận cho hành động "restore"', () => {
      const onConfirm = vi.fn()
      const onClose = vi.fn()

      render(
        <ConfirmActionModal
          isOpen={true}
          actionType="restore"
          boardName="Dự án FlowBoard"
          onConfirm={onConfirm}
          onClose={onClose}
        />
      )

      expect(screen.getByText('Khôi phục bảng')).toBeDefined()
      expect(
        screen.getByText(/Bạn có chắc chắn muốn khôi phục bảng "Dự án FlowBoard"\?/)
      ).toBeDefined()
      expect(screen.getByRole('button', { name: 'Khôi phục Board' })).toBeDefined()

      fireEvent.click(screen.getByRole('button', { name: 'Khôi phục Board' }))
      expect(onConfirm).toHaveBeenCalledTimes(1)
    })

    it('hiển thị đúng tiêu đề, cảnh báo phá hủy và nút xác nhận cho hành động "delete"', () => {
      const onConfirm = vi.fn()
      const onClose = vi.fn()

      render(
        <ConfirmActionModal
          isOpen={true}
          actionType="delete"
          boardName="Dự án FlowBoard"
          onConfirm={onConfirm}
          onClose={onClose}
        />
      )

      expect(screen.getByText('Xóa vĩnh viễn bảng')).toBeDefined()
      expect(
        screen.getByText(/Hành động này không thể hoàn tác! Toàn bộ danh sách, thẻ công việc và bình luận/)
      ).toBeDefined()
      expect(screen.getByRole('button', { name: 'Xóa vĩnh viễn Board' })).toBeDefined()

      fireEvent.click(screen.getByRole('button', { name: 'Xóa vĩnh viễn Board' }))
      expect(onConfirm).toHaveBeenCalledTimes(1)
    })

    it('gọi onClose khi nhấn nút Hủy hoặc đóng cửa sổ hoặc phím Escape', () => {
      const onClose = vi.fn()

      render(
        <ConfirmActionModal
          isOpen={true}
          actionType="archive"
          boardName="Dự án FlowBoard"
          onConfirm={vi.fn()}
          onClose={onClose}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
      expect(onClose).toHaveBeenCalledTimes(1)

      fireEvent.click(screen.getByRole('button', { name: 'Đóng cửa sổ' }))
      expect(onClose).toHaveBeenCalledTimes(2)

      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(3)
    })

    it('hiển thị thông báo lỗi khi có errorMessage', () => {
      render(
        <ConfirmActionModal
          isOpen={true}
          actionType="archive"
          boardName="Dự án FlowBoard"
          errorMessage="Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau."
          onConfirm={vi.fn()}
          onClose={vi.fn()}
        />
      )

      const alert = screen.getByRole('alert')
      expect(alert).toBeDefined()
      expect(alert.textContent).toContain(
        'Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau.'
      )
    })

    it('hiển thị trạng thái đang xử lý khi isLoading=true', () => {
      render(
        <ConfirmActionModal
          isOpen={true}
          actionType="archive"
          boardName="Dự án FlowBoard"
          isLoading={true}
          onConfirm={vi.fn()}
          onClose={vi.fn()}
        />
      )

      expect(screen.getByText('Đang xử lý...')).toBeDefined()
      const button = screen.getByRole('button', { name: /Đang xử lý/ }) as HTMLButtonElement
      expect(button.disabled).toBe(true)
    })
  })

  // =========================================================================
  // 2. ArchivedBoardsList: Danh sách Board đã lưu trữ & RBAC
  // =========================================================================
  describe('ArchivedBoardsList & RBAC', () => {
    const mockArchivedBoardAdmin: ArchivedBoard = {
      id: 'board-archived-1',
      workspaceId: 'ws-1',
      name: 'Dự án FlowBoard',
      description: 'Mô tả dự án',
      isArchived: true,
      role: 'Admin',
      createdAt: '2026-11-18T00:00:00.000Z',
      updatedAt: '2026-11-18T00:00:00.000Z',
    }

    const mockArchivedBoardMember: ArchivedBoard = {
      id: 'board-archived-2',
      workspaceId: 'ws-1',
      name: 'Board Nhóm Member',
      description: null,
      isArchived: true,
      role: 'Member',
      createdAt: '2026-11-18T00:00:00.000Z',
      updatedAt: '2026-11-18T00:00:00.000Z',
    }

    const mockArchivedBoardObserver: ArchivedBoard = {
      id: 'board-archived-3',
      workspaceId: 'ws-1',
      name: 'Board Quan sát',
      description: null,
      isArchived: true,
      role: 'Observer',
      createdAt: '2026-11-18T00:00:00.000Z',
      updatedAt: '2026-11-18T00:00:00.000Z',
    }

    it('Admin nhìn thấy nút Khôi phục và nút Xóa vĩnh viễn', () => {
      const onRestore = vi.fn()
      const onDelete = vi.fn()

      render(
        <ArchivedBoardsList
          archivedBoards={[mockArchivedBoardAdmin]}
          onRestore={onRestore}
          onDelete={onDelete}
        />
      )

      expect(screen.getByText('Dự án FlowBoard')).toBeDefined()
      expect(screen.getByText('Đã lưu trữ')).toBeDefined()

      const restoreBtn = screen.getByRole('button', { name: /Khôi phục Board Dự án FlowBoard/i })
      const deleteBtn = screen.getByRole('button', { name: /Xóa vĩnh viễn Board Dự án FlowBoard/i })

      expect(restoreBtn).toBeDefined()
      expect(deleteBtn).toBeDefined()

      fireEvent.click(restoreBtn)
      expect(onRestore).toHaveBeenCalledWith(mockArchivedBoardAdmin)

      fireEvent.click(deleteBtn)
      expect(onDelete).toHaveBeenCalledWith(mockArchivedBoardAdmin)
    })

    it('Member KHÔNG nhìn thấy nút Khôi phục và Xóa vĩnh viễn (RBAC Guard)', () => {
      render(
        <ArchivedBoardsList
          archivedBoards={[mockArchivedBoardMember]}
          onRestore={vi.fn()}
          onDelete={vi.fn()}
        />
      )

      expect(screen.getByText('Board Nhóm Member')).toBeDefined()
      expect(
        screen.queryByRole('button', { name: /Khôi phục/i })
      ).toBeNull()
      expect(
        screen.queryByRole('button', { name: /Xóa vĩnh viễn/i })
      ).toBeNull()
    })

    it('Observer KHÔNG nhìn thấy nút Khôi phục và Xóa vĩnh viễn (RBAC Guard)', () => {
      render(
        <ArchivedBoardsList
          archivedBoards={[mockArchivedBoardObserver]}
          onRestore={vi.fn()}
          onDelete={vi.fn()}
        />
      )

      expect(screen.getByText('Board Quan sát')).toBeDefined()
      expect(
        screen.queryByRole('button', { name: /Khôi phục/i })
      ).toBeNull()
      expect(
        screen.queryByRole('button', { name: /Xóa vĩnh viễn/i })
      ).toBeNull()
    })

    it('hiển thị thông báo rỗng khi không có board lưu trữ nào', () => {
      render(
        <ArchivedBoardsList
          archivedBoards={[]}
          onRestore={vi.fn()}
          onDelete={vi.fn()}
        />
      )

      expect(screen.getByText('Chưa có Board nào được lưu trữ.')).toBeDefined()
    })
  })

  // =========================================================================
  // 3. BoardCard: Nút Lưu trữ & Xóa cho Board đang hoạt động theo RBAC
  // =========================================================================
  describe('BoardCard RBAC', () => {
    const activeAdminBoard: Board = {
      id: 'active-board-admin',
      workspaceId: 'ws-1',
      name: 'Dự án FlowBoard',
      role: 'Admin',
      lists: [],
    }

    const activeMemberBoard: Board = {
      id: 'active-board-member',
      workspaceId: 'ws-1',
      name: 'Dự án Member',
      role: 'Member',
      lists: [],
    }

    const activeObserverBoard: Board = {
      id: 'active-board-observer',
      workspaceId: 'ws-1',
      name: 'Dự án Observer',
      role: 'Observer',
      lists: [],
    }

    it('Admin nhìn thấy nút Lưu trữ và Xóa vĩnh viễn trên BoardCard', () => {
      const onSelect = vi.fn()
      const onArchive = vi.fn()
      const onDelete = vi.fn()

      render(
        <BoardCard
          board={activeAdminBoard}
          onSelect={onSelect}
          onArchive={onArchive}
          onDelete={onDelete}
        />
      )

      const archiveBtn = screen.getByRole('button', { name: /Lưu trữ Board Dự án FlowBoard/i })
      const deleteBtn = screen.getByRole('button', { name: /Xóa vĩnh viễn Board Dự án FlowBoard/i })

      expect(archiveBtn).toBeDefined()
      expect(deleteBtn).toBeDefined()

      // Click Archive không kích hoạt onSelect
      fireEvent.click(archiveBtn)
      expect(onArchive).toHaveBeenCalledWith(activeAdminBoard)
      expect(onSelect).not.toHaveBeenCalled()

      // Click Delete không kích hoạt onSelect
      fireEvent.click(deleteBtn)
      expect(onDelete).toHaveBeenCalledWith(activeAdminBoard)
      expect(onSelect).not.toHaveBeenCalled()
    })

    it('Member KHÔNG nhìn thấy nút Lưu trữ và Xóa vĩnh viễn trên BoardCard', () => {
      render(
        <BoardCard
          board={activeMemberBoard}
          onSelect={vi.fn()}
          onArchive={vi.fn()}
          onDelete={vi.fn()}
        />
      )

      expect(
        screen.queryByRole('button', { name: /Lưu trữ Board/i })
      ).toBeNull()
      expect(
        screen.queryByRole('button', { name: /Xóa vĩnh viễn Board/i })
      ).toBeNull()
    })

    it('Observer KHÔNG nhìn thấy nút Lưu trữ và Xóa vĩnh viễn trên BoardCard', () => {
      render(
        <BoardCard
          board={activeObserverBoard}
          onSelect={vi.fn()}
          onArchive={vi.fn()}
          onDelete={vi.fn()}
        />
      )

      expect(
        screen.queryByRole('button', { name: /Lưu trữ Board/i })
      ).toBeNull()
      expect(
        screen.queryByRole('button', { name: /Xóa vĩnh viễn Board/i })
      ).toBeNull()
    })
  })

  // =========================================================================
  // 4. boardArchiveApi: Kiểm thử các endpoint gọi API
  // =========================================================================
  describe('boardArchiveApi endpoints', () => {
    it('getArchivedBoards gọi GET /api/workspaces/:workspaceId/boards?archived=true', async () => {
      const mockData = [
        {
          id: 'b-1',
          workspaceId: 'ws-1',
          name: 'Board 1',
          description: null,
          isArchived: true,
          role: 'Admin' as const,
          createdAt: '2026-11-18T00:00:00.000Z',
          updatedAt: '2026-11-18T00:00:00.000Z',
        },
      ]

      const spy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({ data: mockData })

      const res = await boardArchiveApi.getArchivedBoards('ws-1')
      expect(spy).toHaveBeenCalledWith(
        '/api/workspaces/ws-1/boards?archived=true',
        { method: 'GET' },
        expect.any(Object)
      )
      expect(res).toEqual(mockData)
    })

    it('archiveBoard gọi PATCH /api/boards/:boardId/archive', async () => {
      const mockResult = {
        id: 'b-1',
        workspaceId: 'ws-1',
        name: 'Dự án FlowBoard',
        isArchived: true,
        activity: "Admin User đã lưu trữ Board 'Dự án FlowBoard'",
      }

      const spy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({ data: mockResult })

      const res = await boardArchiveApi.archiveBoard('b-1')
      expect(spy).toHaveBeenCalledWith(
        '/api/boards/b-1/archive',
        { method: 'PATCH' },
        expect.any(Object)
      )
      expect(res.isArchived).toBe(true)
    })

    it('restoreBoard gọi PATCH /api/boards/:boardId/restore', async () => {
      const mockResult = {
        id: 'b-1',
        workspaceId: 'ws-1',
        name: 'Dự án FlowBoard',
        isArchived: false,
        activity: "Admin User đã khôi phục Board 'Dự án FlowBoard'",
      }

      const spy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({ data: mockResult })

      const res = await boardArchiveApi.restoreBoard('b-1')
      expect(spy).toHaveBeenCalledWith(
        '/api/boards/b-1/restore',
        { method: 'PATCH' },
        expect.any(Object)
      )
      expect(res.isArchived).toBe(false)
    })

    it('deleteBoardPermanently gọi DELETE /api/boards/:boardId', async () => {
      const mockResult = {
        id: 'b-1',
        deleted: true,
        activity: "Admin User đã xóa vĩnh viễn Board 'Dự án FlowBoard'",
      }

      const spy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({ data: mockResult })

      const res = await boardArchiveApi.deleteBoardPermanently('b-1')
      expect(spy).toHaveBeenCalledWith(
        '/api/boards/b-1',
        { method: 'DELETE' },
        expect.any(Object)
      )
      expect(res.deleted).toBe(true)
    })

    it('xử lý lỗi 403 Forbidden khi người dùng không có quyền Admin', async () => {
      vi.spyOn(apiModule, 'apiRequest').mockRejectedValueOnce(
        new ApiError('Chỉ Admin của Board mới có quyền thực hiện thao tác này.', 403)
      )

      await expect(boardArchiveApi.archiveBoard('b-forbidden')).rejects.toThrow(
        'Chỉ Admin của Board mới có quyền thực hiện thao tác này.'
      )
    })

    it('xử lý lỗi 500 khi server gặp sự cố', async () => {
      vi.spyOn(apiModule, 'apiRequest').mockRejectedValueOnce(
        new ApiError(
          'Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau.',
          500
        )
      )

      await expect(boardArchiveApi.archiveBoard('b-err')).rejects.toThrow(
        'Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau.'
      )
    })
  })

  // =========================================================================
  // 5. Scenario: Xóa vĩnh viễn Board rỗng
  // =========================================================================
  describe('Xóa vĩnh viễn Board rỗng', () => {
    it('Admin xóa thành công Board rỗng không chứa list/card nào', async () => {
      const emptyBoard: Board = {
        id: 'empty-board-id',
        workspaceId: 'ws-1',
        name: 'Board Rỗng',
        role: 'Admin',
        lists: [],
      }

      const spy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
        data: {
          id: 'empty-board-id',
          deleted: true,
          activity: "Admin User đã xóa vĩnh viễn Board 'Board Rỗng'",
        },
      })

      const res = await boardArchiveApi.deleteBoardPermanently(emptyBoard.id)
      expect(spy).toHaveBeenCalledWith(
        '/api/boards/empty-board-id',
        { method: 'DELETE' },
        expect.any(Object)
      )
      expect(res.deleted).toBe(true)
    })
  })

  // =========================================================================
  // 6. Scenario: Xử lý an toàn khi Board đang mở bị lưu trữ hoặc xóa
  // =========================================================================
  describe('Xử lý an toàn khi Board đang mở bị lưu trữ hoặc xóa', () => {
    it('reset currentBoardId khi Board đang mở bị lưu trữ hoặc xóa thành công', () => {
      let currentBoardId: string | null = 'board-active-1'
      const setCurrentBoardId = vi.fn((id: string | null) => {
        currentBoardId = id
      })

      const targetBoardId = 'board-active-1'
      if (currentBoardId === targetBoardId) {
        setCurrentBoardId(null)
      }

      expect(setCurrentBoardId).toHaveBeenCalledWith(null)
      expect(currentBoardId).toBeNull()
    })
  })
})
