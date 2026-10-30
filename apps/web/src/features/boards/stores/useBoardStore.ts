import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Board, CreateBoardInput } from '../types/board.types'
import { MOCK_BOARDS } from '../data/mockBoards'
import { BOARD_NAME_MAX_LENGTH, BOARD_ERROR_MESSAGES } from '../constants/board.constants'
import { isMockMode } from '../../../dataMode'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'

export interface BoardState {
  boards: Board[]
  currentBoardId: string | null
  isLoading: boolean
  errorMessage: string | null
  simulateSystemError: boolean

  getBoardsByWorkspace: (workspaceId: string) => Board[]
  getBoardById: (id: string) => Board | undefined
  fetchBoards: (workspaceId: string) => Promise<void>
  setCurrentBoardId: (id: string | null) => void
  setSimulateSystemError: (simulate: boolean) => void
  clearError: () => void

  createBoard: (
    input: CreateBoardInput
  ) => Promise<{ success: boolean; board?: Board; error?: string }>
}

interface ApiBoard {
  id: string
  workspaceId: string
  name: string
  description: string | null
  createdAt: string
}

interface BoardListResponse {
  data: ApiBoard[]
}

interface CreateBoardResponse {
  data: ApiBoard
}

function mapApiBoard(board: ApiBoard): Board {
  return {
    ...board,
    description: board.description ?? '',
    lists: [],
  }
}

function getApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return BOARD_ERROR_MESSAGES.FORBIDDEN
    }
    return error.message
  }
  if (error instanceof TypeError) return 'Không thể kết nối máy chủ. Hãy kiểm tra API đang chạy.'
  return BOARD_ERROR_MESSAGES.SYSTEM_ERROR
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

      fetchBoards: async (workspaceId: string) => {
        if (isMockMode()) {
          set({ errorMessage: null })
          return
        }

        set({ isLoading: true, errorMessage: null })
        try {
          const session = useAuthStore.getState()
          const response = await apiRequest<BoardListResponse>(
            `/api/workspaces/${encodeURIComponent(workspaceId)}/boards`,
            {},
            {
              accessToken: session.token,
              onAccessToken: (token) => useAuthStore.setState({ token }),
              onUnauthorized: () => useAuthStore.setState({
                user: null,
                token: null,
                isAuthenticated: false,
              }),
            },
          )
          const boards = response.data.map(mapApiBoard)
          set((state) => ({
            boards: [
              ...state.boards.filter((board) => board.workspaceId !== workspaceId),
              ...boards,
            ],
            isLoading: false,
          }))
        } catch (error) {
          set({
            isLoading: false,
            errorMessage: getApiErrorMessage(error),
          })
        }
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
          if (isMockMode() && get().simulateSystemError) {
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

          let newBoard: Board
          if (isMockMode()) {
            await new Promise((resolve) => setTimeout(resolve, 150))
            newBoard = {
              id: `board-${Date.now()}`,
              name: trimmedName,
              workspaceId: input.workspaceId,
              role: 'Admin',
              description: input.description?.trim() || '',
              createdAt: new Date().toISOString(),
              lists: [
                { id: `list-todo-${Date.now()}`, title: 'Cần làm', cards: [] },
                { id: `list-doing-${Date.now()}`, title: 'Đang thực hiện', cards: [] },
                { id: `list-done-${Date.now()}`, title: 'Hoàn thành', cards: [] },
              ],
            }
          } else {
            const session = useAuthStore.getState()
            const response = await apiRequest<CreateBoardResponse>(
              `/api/workspaces/${encodeURIComponent(input.workspaceId)}/boards`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  name: trimmedName,
                  description: input.description?.trim() || undefined,
                }),
              },
              {
                accessToken: session.token,
                onAccessToken: (token) => useAuthStore.setState({ token }),
                onUnauthorized: () => useAuthStore.setState({
                  user: null,
                  token: null,
                  isAuthenticated: false,
                }),
              },
            )
            newBoard = {
              ...mapApiBoard(response.data),
              role: 'Admin',
            }
          }

          set((state) => ({
            boards: [newBoard, ...state.boards],
            currentBoardId: newBoard.id, // Giao diện chuyển hướng vào bên trong bảng vừa tạo
            isLoading: false,
            errorMessage: null,
          }))

          return { success: true, board: newBoard }
        } catch (error) {
          const errorMsg = getApiErrorMessage(error)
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
