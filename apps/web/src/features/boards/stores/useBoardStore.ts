import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Board, BoardCardItem, BoardList, CreateBoardInput, BoardRole } from '../types/board.types'
import type {
  CardMovedPayload,
  CardUpdatedPayload,
  CardCreatedPayload,
  CardDeletedPayload,
  ListCreatedPayload,
  ListUpdatedPayload,
  ListMovedPayload,
  ListDeletedPayload,
} from '../types/websocket.types'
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
import {
  createCardSchema,
  updateCardTitleSchema,
  updateCardDescriptionSchema,
  renameCardResponseSchema,
  updateCardDescriptionResponseSchema,
} from '../schemas/cardSchema'
import { isMockMode } from '../../../dataMode'
import { apiRequest, ApiError } from '../../../api'
import { getApiAuthOptions, useAuthStore } from '../../auth/stores/useAuthStore'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { serverPositionSchema, sortBoardCards } from '../dnd/position'
import { readActiveBoard } from '../archive/archiveApi'

function withoutCachedCover(card: BoardCardItem): BoardCardItem {
  // Remove the previous embedded-URL shape as well as current cover metadata.
  // Covers are always hydrated from the authoritative collection/fixture.
  const result = { ...card } as BoardCardItem & { cover?: unknown }
  delete result.cover
  delete result.coverAttachment
  return result
}

const pendingRenames = new Set<string>()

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
  fetchBoardListsById: (boardId: string) => Promise<void>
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

  deleteList: (boardId: string, listId: string, confirmDeleteCards?: boolean) => Promise<{ success: boolean; error?: string }>

  addCard: (
    boardId: string,
    listId: string,
    title: string
  ) => Promise<{ success: boolean; card?: BoardCardItem; error?: string }>

  renameCard: (
    boardId: string,
    cardId: string,
    newTitle: string
  ) => Promise<{ success: boolean; card?: BoardCardItem; error?: string }>

  updateCardDescription: (
    boardId: string,
    cardId: string,
    description: string
  ) => Promise<{ success: boolean; card?: BoardCardItem; error?: string }>

  handleRemoteCardMove: (payload: CardMovedPayload) => void
  handleRemoteCardUpdate: (payload: CardUpdatedPayload) => void
  handleRemoteCardCreate: (payload: CardCreatedPayload) => void
  handleRemoteCardDelete: (payload: CardDeletedPayload) => void
  handleRemoteListCreate: (payload: ListCreatedPayload) => void
  handleRemoteListUpdate: (payload: ListUpdatedPayload) => void
  handleRemoteListMove: (payload: ListMovedPayload) => void
  handleRemoteListDelete: (payload: ListDeletedPayload) => void
}

interface ApiBoard {
  id: string
  workspaceId: string
  name: string
  description: string | null
  createdAt: string
  role?: string | null
}

interface BoardListResponse {
  data: ApiBoard[]
}

interface CreateBoardResponse {
  data: ApiBoard
}

interface CreateListResponse {
  data: {
    id: string
    boardId: string
    title: string
    position: number
    createdAt: string
    updatedAt: string
  }
}

interface CreateCardResponse {
  data: {
    id: string
    listId: string
    title: string
    position: string
    createdAt: string
    updatedAt: string
  }
}

function mapApiBoard(board: ApiBoard, existingBoard?: Board): Board {
  const normalized = normalizeBoardRole(board.role)
  let role: BoardRole | undefined = undefined

  if (normalized === 'ADMIN') role = 'Admin'
  else if (normalized === 'MEMBER') role = 'Member'
  else if (normalized === 'OBSERVER') role = 'Observer'

  return sortBoardCards({
    ...board,
    description: board.description ?? '',
    role,
    lists: existingBoard?.lists ?? [],
    labels: existingBoard?.labels,
    labelsUnsaved: existingBoard?.labelsUnsaved,
  })
}

let latestWorkspaceRequestId = 0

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

        const requestId = ++latestWorkspaceRequestId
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

          if (requestId !== latestWorkspaceRequestId) {
            return
          }

          set((state) => {
            const existingBoards = new Map(state.boards.map((board) => [board.id, board]))
            const newWorkspaceBoards = response.data.map((board) =>
              mapApiBoard(board, existingBoards.get(board.id))
            )
            const remainingOtherBoards = state.boards.filter((board) => board.workspaceId !== workspaceId)
            const updatedBoards = [...remainingOtherBoards, ...newWorkspaceBoards]

            // Nếu currentBoardId thuộc workspace đang tải nhưng không còn trong danh sách API (bị xóa membership), reset currentBoardId
            const isCurrentBoardStillAvailable = updatedBoards.some(
              (b) => b.id === state.currentBoardId
            )

            return {
              boards: updatedBoards,
              isLoading: false,
              ...(isCurrentBoardStillAvailable ? {} : { currentBoardId: null }),
            }
          })
        } catch (error) {
          if (requestId !== latestWorkspaceRequestId) {
            return
          }

          const isDenied =
            error instanceof ApiError && (error.status === 403 || error.status === 404)
          set((state) => {
            const remainingBoards = isDenied
              ? state.boards.filter((board) => board.workspaceId !== workspaceId)
              : state.boards

            const shouldClearCurrentBoard =
              isDenied &&
              (state.currentBoardId === null ||
                !remainingBoards.some((b) => b.id === state.currentBoardId))

            return {
              boards: remainingBoards,
              isLoading: false,
              errorMessage: getApiErrorMessage(error),
              ...(shouldClearCurrentBoard ? { currentBoardId: null } : {}),
            }
          })
        }

      },

      fetchBoardListsById: async (boardId: string) => {
        if (isMockMode()) {
          const mock = MOCK_BOARDS.find((b) => b.id === boardId)
          if (mock) {
            set((state) => ({
              boards: state.boards.map((b) =>
                b.id === boardId ? { ...b, lists: mock.lists } : b
              ),
            }))
          }
          return
        }

        const lists = await readActiveBoard(boardId)
        set((state) => ({
          boards: state.boards.map((b) =>
            b.id === boardId ? { ...b, lists } : b
          ),
        }))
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
            newBoard = mapApiBoard(response.data)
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
        const board = get().getBoardById(boardId)
        if (!board) return { success: false, error: 'Không tìm thấy bảng.' }

        // Kiểm tra quyền hạn: list:create
        if (!canBoard(normalizeBoardRole(board.role), 'list:create')) {
          return { success: false, error: BOARD_ERROR_MESSAGES.FORBIDDEN }
        }

        const trimmedTitle = title.trim()

        // Edge Case 3: Tên chỉ chứa khoảng trắng
        if (trimmedTitle.length === 0) {
          return { success: false, error: LIST_ERROR_MESSAGES.EMPTY_NAME }
        }

        // Edge Case 5: Tên quá dài
        if (trimmedTitle.length > LIST_NAME_MAX_LENGTH) {
          return { success: false, error: LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH) }
        }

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

        if (isMockMode()) {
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
        }

        try {
          const session = useAuthStore.getState()
          const response = await apiRequest<CreateListResponse>(
            `/api/boards/${encodeURIComponent(boardId)}/lists`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ title: trimmedTitle }),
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

          const newList: BoardList = {
            id: response.data.id,
            title: response.data.title,
            cards: [],
          }

          set((state) => ({
            boards: state.boards.map((b) =>
              b.id === boardId ? { ...b, lists: [...b.lists, newList] } : b
            ),
          }))

          return { success: true, list: newList }
        } catch (error) {
          return { success: false, error: getApiErrorMessage(error) }
        }
      },

      // ─── PBI-010: Đổi tên List ────────────────────────────────────────────────
      renameList: async (boardId: string, listId: string, newTitle: string) => {
        const board = get().getBoardById(boardId)
        if (!board) return { success: false, error: 'Không tìm thấy bảng.' }

        // Kiểm tra quyền hạn: list:update
        if (!canBoard(normalizeBoardRole(board.role), 'list:update')) {
          return { success: false, error: BOARD_ERROR_MESSAGES.FORBIDDEN }
        }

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

        // Kiểm tra trùng tên với list khác trong cùng board
        const isDuplicate = board.lists.some(
          (l) => l.id !== listId && l.title.trim().toLowerCase() === trimmedTitle.toLowerCase()
        )
        if (isDuplicate) {
          return { success: false, error: LIST_ERROR_MESSAGES.DUPLICATE_NAME }
        }

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listId)
        if (!isMockMode() && isUuid) {
          try {
            const session = useAuthStore.getState()
            await apiRequest(
              `/api/boards/${encodeURIComponent(boardId)}/lists/${encodeURIComponent(listId)}`,
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: trimmedTitle }),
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
          } catch (error) {
            return { success: false, error: getApiErrorMessage(error) }
          }
        } else {
          await new Promise((resolve) => setTimeout(resolve, 80))
        }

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
      deleteList: async (boardId: string, listId: string, confirmDeleteCards = false) => {
        const board = get().getBoardById(boardId)
        if (!board) return { success: false, error: 'Không tìm thấy bảng.' }

        // Kiểm tra quyền hạn: list:delete
        if (!canBoard(normalizeBoardRole(board.role), 'list:delete')) {
          return { success: false, error: BOARD_ERROR_MESSAGES.FORBIDDEN }
        }

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listId)
        if (!isMockMode() && isUuid) {
          try {
            const session = useAuthStore.getState()
            await apiRequest(
              `/api/boards/${encodeURIComponent(boardId)}/lists/${encodeURIComponent(listId)}`,
              {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ confirmDeleteCards }),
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
          } catch (error) {
            if (!(error instanceof ApiError && error.status === 404)) {
              return { success: false, error: getApiErrorMessage(error) }
            }
          }
        } else {
          await new Promise((resolve) => setTimeout(resolve, 80))
        }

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

        if (get().simulateCardError) {
          return { success: false, error: CARD_ERROR_MESSAGES.SYSTEM_ERROR }
        }

        const board = get().getBoardById(parsed.data.boardId)
        if (!board) {
          return { success: false, error: 'Không tìm thấy bảng.' }
        }

        const list = board.lists.find((l) => l.id === parsed.data.listId)
        if (!canBoard(normalizeBoardRole(board.role), 'card:create')) {
          return { success: false, error: BOARD_ERROR_MESSAGES.FORBIDDEN }
        }

        if (!list) {
          return { success: false, error: 'Không tìm thấy danh sách.' }
        }

        if (list.cards.length >= MAX_CARDS_PER_LIST) {
          return { success: false, error: CARD_ERROR_MESSAGES.MAX_REACHED }
        }

        if (isMockMode()) {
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
        }

        try {
          const session = useAuthStore.getState()
          const response = await apiRequest<CreateCardResponse>(
            `/api/boards/${encodeURIComponent(parsed.data.boardId)}/lists/${encodeURIComponent(parsed.data.listId)}/cards`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ title: parsed.data.title }),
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

          const newCard: BoardCardItem = {
            id: response.data.id,
            title: response.data.title,
            position: response.data.position,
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
        } catch (error) {
          return { success: false, error: getApiErrorMessage(error) }
        }
      },

      // ─── PBI-023: Đổi tên Card trực tiếp (Inline Edit) ────────────────────────
      renameCard: async (boardId: string, cardId: string, newTitle: string) => {
        const parsed = updateCardTitleSchema.safeParse({ boardId, cardId, title: newTitle })
        if (!parsed.success) {
          const errorMsg = parsed.error.issues[0]?.message || CARD_ERROR_MESSAGES.EMPTY_TITLE
          return { success: false, error: errorMsg }
        }

        const board = get().getBoardById(parsed.data.boardId)
        if (!board) {
          return { success: false, error: 'Không tìm thấy bảng.' }
        }

        if (!canBoard(normalizeBoardRole(board.role), 'card:update')) {
          return { success: false, error: BOARD_ERROR_MESSAGES.FORBIDDEN }
        }

        const existingCard = board.lists
          .flatMap((l) => l.cards)
          .find((c) => c.id === parsed.data.cardId)
        if (!existingCard) {
          return { success: false, error: 'Không tìm thấy thẻ.' }
        }

        if (get().simulateCardError) {
          return { success: false, error: CARD_ERROR_MESSAGES.RENAME_SYSTEM_ERROR }
        }

        if (isMockMode()) {
          const updatedCard: BoardCardItem = {
            ...existingCard,
            title: parsed.data.title,
          }

          set((state) => ({
            boards: state.boards.map((b) =>
              b.id === parsed.data.boardId
                ? {
                    ...b,
                    lists: b.lists.map((l) => ({
                      ...l,
                      cards: l.cards.map((c) =>
                        c.id === parsed.data.cardId ? updatedCard : c
                      ),
                    })),
                  }
                : b
            ),
          }))

          return { success: true, card: updatedCard }
        }

        const key = JSON.stringify([boardId, cardId])
        if (pendingRenames.has(key)) return { success: false, error: 'Đang lưu tên thẻ. Vui lòng chờ.' }
        pendingRenames.add(key)
        const auth = getApiAuthOptions()
        let stale = false
        const isSessionCurrent = () => !stale && auth.isSessionCurrent()
        const stopBoard = useBoardStore.subscribe((state, previous) => {
          const latest = state.boards.find(item => item.id === boardId)
          const currentCard = latest?.lists.flatMap(list => list.cards).find(item => item.id === cardId)
          if (!latest || latest.workspaceId !== board.workspaceId || !currentCard
            || !canBoard(normalizeBoardRole(latest.role), 'card:update')
            || currentCard.title !== existingCard.title || state.currentBoardId !== previous.currentBoardId) stale = true
        })
        try {
          const response = await apiRequest<unknown>(
            '/api/cards/' + encodeURIComponent(cardId),
            { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: parsed.data.title }) },
            {
              ...auth, isSessionCurrent,
            },
          )
          if (!isSessionCurrent()) throw new ApiError('Thẻ, quyền hoặc phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'STALE_RESPONSE')
          const result = renameCardResponseSchema.safeParse(response)
          const current = get().getBoardById(boardId)
          if (!result.success || result.data.data.id !== cardId || result.data.data.title !== parsed.data.title
            || !current?.lists.some(list => list.id === result.data.data.listId)) {
            throw new ApiError('Phản hồi đổi tên thẻ không hợp lệ.', 502, 'INVALID_RESPONSE')
          }
          const dto = result.data.data
          // Stop observing before our own commit; patch the latest Card in its current List.
          stopBoard()
          set(state => ({ boards: state.boards.map(item => item.id !== boardId ? item : {
            ...item, lists: item.lists.map(list => ({ ...list, cards: list.cards.map(card => card.id !== cardId ? card : {
              ...card, title: dto.title,
              ...(!serverPositionSchema.safeParse(card.position).success && list.id === dto.listId ? { position: dto.position } : {}),
            }) })),
          }) }))
          return { success: true, card: { ...existingCard, title: dto.title } }
        } catch (error) {
          return { success: false, error: error instanceof ApiError ? error.message : getApiErrorMessage(error) }
        } finally {
          stopBoard(); pendingRenames.delete(key)
        }
      },

      updateCardDescription: async (boardId: string, cardId: string, description: string) => {
        const parsed = updateCardDescriptionSchema.safeParse({ boardId, cardId, description })
        if (!parsed.success) {
          return { success: false, error: parsed.error.issues[0]?.message ?? 'Mô tả thẻ không hợp lệ.' }
        }

        const board = get().getBoardById(parsed.data.boardId)
        if (!board) return { success: false, error: 'Không tìm thấy bảng.' }
        if (!canBoard(normalizeBoardRole(board.role), 'card:update')) {
          return { success: false, error: BOARD_ERROR_MESSAGES.FORBIDDEN }
        }
        const existingCard = board.lists.flatMap(list => list.cards).find(card => card.id === parsed.data.cardId)
        if (!existingCard) return { success: false, error: 'Không tìm thấy thẻ.' }
        if (get().simulateCardError) return { success: false, error: CARD_ERROR_MESSAGES.SYSTEM_ERROR }

        if (isMockMode()) {
          const updatedCard = { ...existingCard, description: parsed.data.description }
          set(state => ({
            boards: state.boards.map(item => item.id !== parsed.data.boardId ? item : {
              ...item,
              lists: item.lists.map(list => ({
                ...list,
                cards: list.cards.map(card => card.id === parsed.data.cardId ? updatedCard : card),
              })),
            }),
          }))
          return { success: true, card: updatedCard }
        }

        const auth = getApiAuthOptions()
        let stale = false
        const isCurrent = () => !stale && auth.isSessionCurrent()
        const stopBoard = useBoardStore.subscribe((state, previous) => {
          const latest = state.boards.find(item => item.id === boardId)
          const currentCard = latest?.lists.find(list => list.cards.some(item => item.id === cardId))
            ?.cards.find(item => item.id === cardId)
          if (!latest || latest.workspaceId !== board.workspaceId || latest.role !== board.role || !currentCard
            || currentCard.description !== existingCard.description
            || state.currentBoardId !== previous.currentBoardId) stale = true
        })
        try {
          const response = await apiRequest<unknown>(
            `/api/cards/${encodeURIComponent(parsed.data.cardId)}`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ description: parsed.data.description }),
            },
            { ...auth, isSessionCurrent: isCurrent },
          )
          if (!isCurrent()) throw new ApiError('Thẻ, quyền hoặc phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'STALE_RESPONSE')
          const result = updateCardDescriptionResponseSchema.safeParse(response)
          if (!result.success || result.data.data.id !== parsed.data.cardId
            || result.data.data.description !== parsed.data.description
            || !get().getBoardById(parsed.data.boardId)?.lists.some(list => list.id === result.data.data.listId)) {
            throw new ApiError('Phản hồi cập nhật mô tả thẻ không hợp lệ.', 502, 'INVALID_RESPONSE')
          }
          const dto = result.data.data
          stopBoard()
          set(state => ({
            boards: state.boards.map(item => item.id !== parsed.data.boardId ? item : {
              ...item,
              lists: item.lists.map(list => ({
                ...list,
                cards: list.cards.map(card => card.id === parsed.data.cardId
                  ? { ...card, description: dto.description }
                  : card),
              })),
            }),
          }))
          return { success: true, card: { ...existingCard, description: dto.description } }
        } catch (error) {
          if (isCurrent() && error instanceof ApiError && error.status === 403) {
            set(state => ({ boards: state.boards.map(item => item.id === boardId ? { ...item, role: undefined } : item) }))
          }
          return { success: false, error: getApiErrorMessage(error) }
        } finally {
          stopBoard()
        }
      },

      handleRemoteCardMove: (payload: CardMovedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state

          const targetCardId = payload.card?.id || payload.cardId
          if (!targetCardId) return state

          let existingCard: BoardCardItem | undefined
          for (const list of board.lists) {
            const found = list.cards.find((c) => c.id === targetCardId)
            if (found) {
              existingCard = found
              break
            }
          }

          const cardToPlace: BoardCardItem = payload.card
            ? { ...(existingCard ?? {}), ...payload.card }
            : existingCard
              ? { ...existingCard, ...(payload.position ? { position: payload.position } : {}) }
              : ({ id: targetCardId, title: 'Untitled' } as BoardCardItem)

          const srcListId = payload.fromListId || payload.sourceListId
          const dstListId =
            payload.toListId ||
            payload.targetListId ||
            (payload.card as unknown as { listId?: string })?.listId

          const updatedLists = board.lists.map((list) => {
            if (srcListId && list.id === srcListId && list.id !== dstListId) {
              return {
                ...list,
                cards: list.cards.filter((c) => c.id !== targetCardId),
              }
            }
            if (dstListId && list.id === dstListId) {
              const withoutTarget = list.cards.filter((c) => c.id !== targetCardId)
              const nextCards = [...withoutTarget]
              if (
                typeof payload.newPosition === 'number' &&
                payload.newPosition >= 0 &&
                payload.newPosition <= nextCards.length
              ) {
                nextCards.splice(payload.newPosition, 0, cardToPlace)
              } else {
                nextCards.push(cardToPlace)
              }
              return { ...list, cards: nextCards }
            }
            if (dstListId && list.cards.some((c) => c.id === targetCardId) && list.id !== dstListId) {
              return {
                ...list,
                cards: list.cards.filter((c) => c.id !== targetCardId),
              }
            }
            return list
          })

          return {
            boards: state.boards.map((b) =>
              b.id === board.id ? (payload.newPosition === undefined ? sortBoardCards({ ...b, lists: updatedLists }) : { ...b, lists: updatedLists }) : b
            ),
          }
        })
      },

      handleRemoteCardUpdate: (payload: CardUpdatedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state

          const targetCardId = payload.card?.id || payload.cardId
          if (!targetCardId) return state

          const updates = payload.card ? payload.card : payload.updates

          return {
            boards: state.boards.map((b) =>
              b.id !== board.id
                ? b
                : {
                    ...b,
                    lists: b.lists.map((list) => ({
                      ...list,
                      cards: list.cards.map((card) =>
                        card.id === targetCardId ? { ...card, ...updates } : card
                      ),
                    })),
                  }
            ),
          }
        })
      },

      handleRemoteCardCreate: (payload: CardCreatedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state

          const targetListId =
            payload.listId || (payload.card as unknown as { listId?: string })?.listId
          if (!targetListId) return state

          return {
            boards: state.boards.map((b) =>
              b.id !== board.id
                ? b
                : sortBoardCards({
                    ...b,
                    lists: b.lists.map((list) => {
                      if (list.id !== targetListId) return list
                      if (list.cards.some((c) => c.id === payload.card.id)) {
                        return {
                          ...list,
                          cards: list.cards.map((c) =>
                            c.id === payload.card.id ? { ...c, ...payload.card } : c
                          ),
                        }
                      }
                      return { ...list, cards: [...list.cards, payload.card] }
                    }),
                  })
            ),
          }
        })
      },

      handleRemoteCardDelete: (payload: CardDeletedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state

          return {
            boards: state.boards.map((b) =>
              b.id !== board.id
                ? b
                : {
                    ...b,
                    lists: b.lists.map((list) => ({
                      ...list,
                      cards: list.cards.filter((c) => c.id !== payload.cardId),
                    })),
                  }
            ),
          }
        })
      },

      handleRemoteListCreate: (payload: ListCreatedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state
          if (board.lists.some((l) => l.id === payload.list.id)) return state

          return {
            boards: state.boards.map((b) =>
              b.id !== board.id ? b : { ...b, lists: [...b.lists, { ...payload.list, cards: payload.list.cards ?? [] }] }
            ),
          }
        })
      },

      handleRemoteListUpdate: (payload: ListUpdatedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state

          const targetListId = payload.list?.id || payload.listId
          if (!targetListId) return state

          const updatedTitle = payload.list?.title || payload.title

          return {
            boards: state.boards.map((b) =>
              b.id !== board.id
                ? b
                : {
                    ...b,
                    lists: b.lists.map((list) => {
                      if (list.id !== targetListId) return list
                      return payload.list
                        ? { ...list, ...payload.list }
                        : { ...list, ...(updatedTitle ? { title: updatedTitle } : {}) }
                    }),
                  }
            ),
          }
        })
      },

      handleRemoteListMove: (payload: ListMovedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state

          const targetList = board.lists.find((l) => l.id === payload.listId)
          if (!targetList) return state

          const remaining = board.lists.filter((l) => l.id !== payload.listId)
          const nextLists = [...remaining]
          const insertIdx = Math.max(0, Math.min(payload.newPosition ?? 0, nextLists.length))
          nextLists.splice(insertIdx, 0, targetList)

          return {
            boards: state.boards.map((b) =>
              b.id !== board.id ? b : { ...b, lists: nextLists }
            ),
          }
        })
      },

      handleRemoteListDelete: (payload: ListDeletedPayload) => {
        set((state) => {
          const board = state.boards.find(
            (b) => b.id.toLowerCase() === (payload.boardId ?? state.currentBoardId)?.toLowerCase()
          )
          if (!board) return state

          return {
            boards: state.boards.map((b) =>
              b.id !== board.id
                ? b
                : { ...b, lists: b.lists.filter((l) => l.id !== payload.listId) }
            ),
          }
        })
      },
    }),
    {
      name: isMockMode() ? 'flowboard-boards-storage' : 'flowboard-boards-storage-api',
      storage: createJSONStorage(() => safeStorage),
      // Signed URLs are temporary; mock image bytes can exceed localStorage's
      // quota. Hydrate covers from the Board API / mock IndexedDB collection.
      partialize: (state) => ({ boards: state.boards.map(board => ({ ...board,
        lists: board.lists.map(list => ({ ...list, cards: list.cards.map(withoutCachedCover) })),
      })) }),
      merge: (persisted, current) => {
        const cached = persisted as { boards?: Board[] } | undefined
        return { ...current, boards: cached?.boards?.map(board => {
          const hydrated = { ...board, lists: board.lists.map(list => ({ ...list, cards: list.cards.map(withoutCachedCover) })) }
          return isMockMode() ? hydrated : sortBoardCards(hydrated)
        }) ?? current.boards }
      },
    }
  )
)
