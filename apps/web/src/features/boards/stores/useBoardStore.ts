import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Board, CreateBoardInput } from '../types/board.types'
import { MOCK_BOARDS } from '../data/mockBoards'
import { BOARD_NAME_MAX_LENGTH, BOARD_ERROR_MESSAGES } from '../constants/board.constants'
import { isMockMode } from '../../../dataMode'

export interface BoardState {
  boards: Board[]
  currentBoardId: string | null
  isLoading: boolean
  errorMessage: string | null
  simulateSystemError: boolean

  getBoardsByWorkspace: (workspaceId: string) => Board[]
  getBoardById: (id: string) => Board | undefined
  setCurrentBoardId: (id: string | null) => void
  setSimulateSystemError: (simulate: boolean) => void
  clearError: () => void

  createBoard: (
    input: CreateBoardInput
  ) => Promise<{ success: boolean; board?: Board; error?: string }>
}

const safeStorage = {
  getItem: (name: string): string | null => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(name)
      }
    } catch {
      // Fallback
    }
    return null
  },
  setItem: (name: string, value: string): void => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(name, value)
      }
    } catch {
      // Fallback
    }
  },
  removeItem: (name: string): void => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(name)
      }
    } catch {
      // Fallback
    }
  },
}

export const useBoardStore = create<BoardState>()(
  persist(
    (set, get) => ({
      boards: isMockMode() ? MOCK_BOARDS : [],
      currentBoardId: null,
      isLoading: false,
      errorMessage: null,
      simulateSystemError: false,

      getBoardsByWorkspace: (workspaceId: string) => {
        return get().boards.filter((b) => b.workspaceId === workspaceId)
      },

      getBoardById: (id: string) => {
        return get().boards.find((b) => b.id === id)
      },

      setCurrentBoardId: (id: string | null) => {
        set({ currentBoardId: id, errorMessage: null })
      },

      setSimulateSystemError: (simulate: boolean) => {
        set({ simulateSystemError: simulate })
      },

      clearError: () => {
        set({ errorMessage: null })
      },

      createBoard: async (input: CreateBoardInput) => {
        set({ isLoading: true, errorMessage: null })

        try {
          if (!isMockMode()) {
            const errorMsg = BOARD_ERROR_MESSAGES.API_NOT_AVAILABLE
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

          // Mô phỏng độ trễ mạng nhẹ (150ms)
          await new Promise((resolve) => setTimeout(resolve, 150))

          // Edge Case 4: Xử lý lỗi hệ thống khi tạo Board (ví dụ API trả về lỗi 500)
          if (get().simulateSystemError) {
            const errorMsg = BOARD_ERROR_MESSAGES.SYSTEM_ERROR
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

          const trimmedName = input.name ? input.name.trim() : ''

          // Edge Case 2: Tên chỉ chứa khoảng trắng hoặc để trống
          if (trimmedName.length === 0) {
            const errorMsg = BOARD_ERROR_MESSAGES.EMPTY_NAME
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

          // Edge Case 3: Tên quá dài
          if (trimmedName.length > BOARD_NAME_MAX_LENGTH) {
            const errorMsg = BOARD_ERROR_MESSAGES.NAME_TOO_LONG(BOARD_NAME_MAX_LENGTH)
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

          // Edge Case 1: Trùng tên Board trong cùng Workspace
          const existingBoards = get().getBoardsByWorkspace(input.workspaceId)
          const isDuplicate = existingBoards.some(
            (b) => b.name.trim().toLowerCase() === trimmedName.toLowerCase()
          )

          if (isDuplicate) {
            const errorMsg = BOARD_ERROR_MESSAGES.DUPLICATE_NAME
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

          // Scenario 1: Tạo Board mới thành công liên kết với Workspace & gán quyền Admin
          const newBoard: Board = {
            id: `board-${Date.now()}`,
            name: trimmedName,
            workspaceId: input.workspaceId,
            role: 'Admin', // Người dùng tự động được gán quyền Admin của Board này
            description: input.description?.trim() || '',
            createdAt: new Date().toISOString(),
            lists: [
              { id: `list-todo-${Date.now()}`, title: 'Cần làm', cards: [] },
              { id: `list-doing-${Date.now()}`, title: 'Đang thực hiện', cards: [] },
              { id: `list-done-${Date.now()}`, title: 'Hoàn thành', cards: [] },
            ],
          }

          set((state) => ({
            boards: [newBoard, ...state.boards],
            currentBoardId: newBoard.id, // Giao diện chuyển hướng vào bên trong bảng vừa tạo
            isLoading: false,
            errorMessage: null,
          }))

          return { success: true, board: newBoard }
        } catch {
          const errorMsg = BOARD_ERROR_MESSAGES.SYSTEM_ERROR
          set({ isLoading: false, errorMessage: errorMsg })
          return { success: false, error: errorMsg }
        }
      },
    }),
    {
      name: isMockMode() ? 'flowboard-boards-storage' : 'flowboard-boards-storage-api',
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({ boards: state.boards }),
    }
  )
)
