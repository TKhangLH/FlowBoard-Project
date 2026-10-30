import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Board, BoardCardItem, BoardList, CreateBoardInput } from '../types/board.types'
import { MOCK_BOARDS } from '../data/mockBoards'
import {
  BOARD_NAME_MAX_LENGTH,
  BOARD_ERROR_MESSAGES,
  LIST_NAME_MAX_LENGTH,
  MAX_LISTS_PER_BOARD,
  LIST_ERROR_MESSAGES,
  MAX_CARDS_PER_LIST,
  CARD_ERROR_MESSAGES,
} from '../constants/board.constants'
import { createCardSchema } from '../schemas/cardSchema'
import { isMockMode } from '../../../dataMode'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'

let cardIdSequence = 0

function createUniqueCardId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `card-${crypto.randomUUID()}`
  }
  cardIdSequence += 1
  return `card-${Date.now()}-${cardIdSequence}`
}

export interface BoardState {
  boards: Board[]
  currentBoardId: string | null
  isLoading: boolean
  errorMessage: string | null
  simulateSystemError: boolean
  simulateListError: boolean
  simulateCardError: boolean

  getBoardsByWorkspace: (workspaceId: string) => Board[]
  getBoardById: (id: string) => Board | undefined
  fetchBoards: (workspaceId: string) => Promise<void>
  setCurrentBoardId: (id: string | null) => void
  setSimulateSystemError: (simulate: boolean) => void
  setSimulateListError: (simulate: boolean) => void
  setSimulateCardError: (simulate: boolean) => void
  clearError: () => void

  createBoard: (
    input: CreateBoardInput
  ) => Promise<{ success: boolean; board?: Board; error?: string }>

  addList: (
    boardId: string,
    title: string
  ) => Promise<{ success: boolean; list?: BoardList; error?: string }>

  renameList: (
    boardId: string,
    listId: string,
    newTitle: string
  ) => Promise<{ success: boolean; error?: string }>

  deleteList: (boardId: string, listId: string) => Promise<{ success: boolean; error?: string }>

  addCard: (
    boardId: string,
    listId: string,
    title: string
  ) => Promise<{ success: boolean; card?: BoardCardItem; error?: string }>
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

function mapApiBoard(board: ApiBoard, existingBoard?: Board): Board {
  return {
    ...board,
    description: board.description ?? '',
    role: existingBoard?.role,
    lists: existingBoard?.lists ?? [],
  }
}

function getApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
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
      simulateListError: false,
      simulateCardError: false,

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
          set((state) => {
            const existingBoards = new Map(state.boards.map((board) => [board.id, board]))
            return {
              boards: [
                ...state.boards.filter((board) => board.workspaceId !== workspaceId),
                ...response.data.map((board) =>
                  mapApiBoard(board, existingBoards.get(board.id))
                ),
              ],
              isLoading: false,
            }
          })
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

      setSimulateListError: (simulate: boolean) => {
        set({ simulateListError: simulate })
      },

      setSimulateCardError: (simulate: boolean) => {
        set({ simulateCardError: simulate })
      },

      clearError: () => {
        set({ errorMessage: null })
      },

      // ─── PBI-008: Tạo Board ───────────────────────────────────────────────────
      createBoard: async (input: CreateBoardInput) => {
        set({ isLoading: true, errorMessage: null })

        try {
          if (isMockMode() && get().simulateSystemError) {
            const errorMsg = BOARD_ERROR_MESSAGES.SYSTEM_ERROR
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

          const trimmedName = input.name ? input.name.trim() : ''

          if (trimmedName.length === 0) {
            const errorMsg = BOARD_ERROR_MESSAGES.EMPTY_NAME
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

          if (trimmedName.length > BOARD_NAME_MAX_LENGTH) {
            const errorMsg = BOARD_ERROR_MESSAGES.NAME_TOO_LONG(BOARD_NAME_MAX_LENGTH)
            set({ isLoading: false, errorMessage: errorMsg })
            return { success: false, error: errorMsg }
          }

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
            currentBoardId: newBoard.id,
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

      // ─── PBI-010: Thêm List ───────────────────────────────────────────────────
      addList: async (boardId: string, title: string) => {
        const trimmedTitle = title.trim()

        // Edge Case 3: Tên chỉ chứa khoảng trắng
        if (trimmedTitle.length === 0) {
          return { success: false, error: LIST_ERROR_MESSAGES.EMPTY_NAME }
        }

        // Edge Case 5: Tên quá dài
        if (trimmedTitle.length > LIST_NAME_MAX_LENGTH) {
          return { success: false, error: LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH) }
        }

        const board = get().getBoardById(boardId)
        if (!board) return { success: false, error: 'Không tìm thấy bảng.' }

        // Edge Case 2: Board đạt giới hạn số lượng List
        if (board.lists.length >= MAX_LISTS_PER_BOARD) {
          return { success: false, error: LIST_ERROR_MESSAGES.MAX_REACHED }
        }

        // Edge Case 1: Trùng tên List trong cùng Board
        const isDuplicate = board.lists.some(
          (l) => l.title.trim().toLowerCase() === trimmedTitle.toLowerCase()
        )
        if (isDuplicate) {
          return { success: false, error: LIST_ERROR_MESSAGES.DUPLICATE_NAME }
        }

        await new Promise((resolve) => setTimeout(resolve, 80))

        const newList: BoardList = {
          id: `list-${Date.now()}`,
          title: trimmedTitle,
          cards: [],
        }

        set((state) => ({
          boards: state.boards.map((b) =>
            b.id === boardId ? { ...b, lists: [...b.lists, newList] } : b
          ),
        }))

        return { success: true, list: newList }
      },

      // ─── PBI-010: Đổi tên List ────────────────────────────────────────────────
      renameList: async (boardId: string, listId: string, newTitle: string) => {
        const trimmedTitle = newTitle.trim()

        // Edge Case 4: Tên mới chỉ chứa khoảng trắng
        if (trimmedTitle.length === 0) {
          return { success: false, error: LIST_ERROR_MESSAGES.RENAME_EMPTY }
        }

        // Edge Case 5: Tên quá dài
        if (trimmedTitle.length > LIST_NAME_MAX_LENGTH) {
          return { success: false, error: LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH) }
        }

        // Edge Case 6: Lỗi hệ thống khi đổi tên (mô phỏng)
        if (get().simulateListError) {
          return { success: false, error: LIST_ERROR_MESSAGES.RENAME_SYSTEM_ERROR }
        }

        const board = get().getBoardById(boardId)
        if (!board) return { success: false, error: 'Không tìm thấy bảng.' }

        // Kiểm tra trùng tên với list khác trong cùng board
        const isDuplicate = board.lists.some(
          (l) => l.id !== listId && l.title.trim().toLowerCase() === trimmedTitle.toLowerCase()
        )
        if (isDuplicate) {
          return { success: false, error: LIST_ERROR_MESSAGES.DUPLICATE_NAME }
        }

        await new Promise((resolve) => setTimeout(resolve, 80))

        set((state) => ({
          boards: state.boards.map((b) =>
            b.id === boardId
              ? {
                  ...b,
                  lists: b.lists.map((l) =>
                    l.id === listId ? { ...l, title: trimmedTitle } : l
                  ),
                }
              : b
          ),
        }))

        return { success: true }
      },

      // ─── PBI-010: Xóa List ────────────────────────────────────────────────────
      deleteList: async (boardId: string, listId: string) => {
        await new Promise((resolve) => setTimeout(resolve, 80))

        set((state) => ({
          boards: state.boards.map((b) =>
            b.id === boardId
              ? { ...b, lists: b.lists.filter((l) => l.id !== listId) }
              : b
          ),
        }))

        return { success: true }
      },

      // ─── PBI-011: Tạo nhanh Card vào cuối List ────────────────────────────────
      addCard: async (boardId: string, listId: string, title: string) => {
        const parsed = createCardSchema.safeParse({ boardId, listId, title })
        if (!parsed.success) {
          const errorMsg = parsed.error.issues[0]?.message || CARD_ERROR_MESSAGES.EMPTY_TITLE
          return { success: false, error: errorMsg }
        }

        if (!isMockMode()) {
          return { success: false, error: CARD_ERROR_MESSAGES.API_NOT_AVAILABLE }
        }

        if (get().simulateCardError) {
          return { success: false, error: CARD_ERROR_MESSAGES.SYSTEM_ERROR }
        }

        const board = get().getBoardById(parsed.data.boardId)
        if (!board) {
          return { success: false, error: 'Không tìm thấy bảng.' }
        }

        const list = board.lists.find((l) => l.id === parsed.data.listId)
        if (!list) {
          return { success: false, error: 'Không tìm thấy danh sách.' }
        }

        if (list.cards.length >= MAX_CARDS_PER_LIST) {
          return { success: false, error: CARD_ERROR_MESSAGES.MAX_REACHED }
        }

        const newCard: BoardCardItem = {
          id: createUniqueCardId(),
          title: parsed.data.title,
        }

        set((state) => ({
          boards: state.boards.map((b) =>
            b.id === parsed.data.boardId
              ? {
                  ...b,
                  lists: b.lists.map((l) =>
                    l.id === parsed.data.listId
                      ? { ...l, cards: [...l.cards, newCard] }
                      : l
                  ),
                }
              : b
          ),
        }))

        return { success: true, card: newCard }
      },
    }),
    {
      name: isMockMode() ? 'flowboard-boards-storage' : 'flowboard-boards-storage-api',
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({ boards: state.boards }),
    }
  )
)
