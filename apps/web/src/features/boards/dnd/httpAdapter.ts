import { apiRequest } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { normalizeBoardRole } from '../../board-permissions'
import type { Board, BoardCardItem, BoardList, BoardRole } from '../types/board.types'
import type { CardMoveAdapter, MoveCardIntent } from './model'

export interface MoveCardApiPayload {
  targetListId: string
  prevKey: string | null
  nextKey: string | null
}

export interface MovedCardDto {
  id: string
  listId: string
  title: string
  position: string
  createdAt: string
  updatedAt: string
}

interface MoveCardApiResponse {
  data: MovedCardDto
}

interface ApiBoardSnapshotCard {
  id: string
  listId?: string
  title: string
  position: string
}

interface ApiBoardSnapshotList {
  id: string
  boardId?: string
  title: string
  position?: number
  cards: ApiBoardSnapshotCard[]
}

interface ApiBoardSnapshot {
  id: string
  workspaceId: string
  name: string
  description?: string | null
  createdAt?: string
  role?: string | null
  lists?: ApiBoardSnapshotList[]
}

interface LoadBoardApiResponse {
  data: ApiBoardSnapshot
}

export class CardMovePayloadError extends Error {
  readonly status = 400

  constructor(message: string) {
    super(message)
    this.name = 'CardMovePayloadError'
  }
}

function readNeighborPosition(card: BoardCardItem | undefined, label: 'previousCardId' | 'nextCardId'): string {
  const raw = typeof card?.position === 'string' ? card.position.trim() : ''
  if (!raw) {
    throw new CardMovePayloadError(`Thẻ lân cận (${label}) chưa có position hợp lệ từ máy chủ.`)
  }
  return raw
}

export function buildMoveCardPayload(board: Board, intent: MoveCardIntent): MoveCardApiPayload {
  if (board.id !== intent.boardId) {
    throw new CardMovePayloadError('Bảng hiện tại không khớp với yêu cầu di chuyển thẻ.')
  }

  const cardExists = board.lists.some((list) => list.cards.some((card) => card.id === intent.cardId))
  if (!cardExists) {
    throw new CardMovePayloadError('Không tìm thấy thẻ cần di chuyển trong bảng.')
  }

  const targetList = board.lists.find((list) => list.id === intent.targetListId)
  if (!targetList) {
    throw new CardMovePayloadError('Không tìm thấy danh sách đích trong bảng.')
  }

  // Các thẻ còn lại trong danh sách đích (không tính thẻ đang kéo)
  const remainingCards = targetList.cards.filter((card) => card.id !== intent.cardId)

  const slotIndex =
    intent.nextCardId === null
      ? remainingCards.length
      : remainingCards.findIndex((card) => card.id === intent.nextCardId)

  if (slotIndex < 0) {
    throw new CardMovePayloadError('Không tìm thấy thẻ đứng sau (nextCardId) trong danh sách đích.')
  }

  const expectedPrevCard = slotIndex > 0 ? remainingCards[slotIndex - 1] : undefined
  const expectedNextCard = slotIndex < remainingCards.length ? remainingCards[slotIndex] : undefined

  if ((expectedPrevCard?.id ?? null) !== intent.previousCardId) {
    throw new CardMovePayloadError('Thứ tự thẻ lân cận (previousCardId) không còn khớp với danh sách đích.')
  }

  const prevKey =
    intent.previousCardId === null ? null : readNeighborPosition(expectedPrevCard, 'previousCardId')
  const nextKey =
    intent.nextCardId === null ? null : readNeighborPosition(expectedNextCard, 'nextCardId')

  if (prevKey !== null && nextKey !== null && prevKey >= nextKey) {
    throw new CardMovePayloadError(
      prevKey === nextKey
        ? 'prevKey và nextKey không được trùng nhau'
        : 'prevKey phải nhỏ hơn nextKey',
    )
  }

  return {
    targetListId: intent.targetListId,
    prevKey,
    nextKey,
  }
}

function mapSnapshotRole(rawRole: string | null | undefined): BoardRole | undefined {
  const normalized = normalizeBoardRole(rawRole)
  if (normalized === 'ADMIN') return 'Admin'
  if (normalized === 'MEMBER') return 'Member'
  if (normalized === 'OBSERVER') return 'Observer'
  return undefined
}

function compareLexicographical(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

export function parseBoardSnapshotResponse(boardId: string, payload: unknown): Board {
  if (typeof payload !== 'object' || payload === null || !('data' in payload)) {
    throw new Error('Phản hồi dữ liệu bảng từ máy chủ không hợp lệ.')
  }

  const data = (payload as LoadBoardApiResponse).data
  if (typeof data !== 'object' || data === null || data.id !== boardId) {
    throw new Error('ID bảng trả về từ máy chủ không khớp.')
  }

  if (!Array.isArray(data.lists)) {
    throw new Error('API đọc bảng hiện chưa trả về danh sách cột và thẻ (lists).')
  }

  const sortedLists = [...data.lists].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))

  const lists: BoardList[] = sortedLists.map((list) => {
    if (!list || typeof list.id !== 'string' || typeof list.title !== 'string' || !Array.isArray(list.cards)) {
      throw new Error('Dữ liệu danh sách trong bảng không hợp lệ.')
    }

    const sortedCards = [...list.cards].sort((a, b) =>
      compareLexicographical(a.position ?? '', b.position ?? ''),
    )

    const cards: BoardCardItem[] = sortedCards.map((card) => {
      if (
        !card ||
        typeof card.id !== 'string' ||
        typeof card.title !== 'string' ||
        typeof card.position !== 'string' ||
        card.position.trim().length === 0
      ) {
        throw new Error('Dữ liệu thẻ trả về thiếu position hợp lệ.')
      }
      return {
        id: card.id,
        title: card.title,
        position: card.position.trim(),
      }
    })

    return {
      id: list.id,
      title: list.title,
      cards,
    }
  })

  return {
    id: data.id,
    workspaceId: typeof data.workspaceId === 'string' ? data.workspaceId : '',
    name: typeof data.name === 'string' ? data.name : '',
    description: data.description ?? '',
    ...(typeof data.createdAt === 'string' ? { createdAt: data.createdAt } : {}),
    role: mapSnapshotRole(data.role),
    lists,
  }
}

export interface HttpCardMoveAdapterOptions {

  readBoard: (boardId: string) => Board | undefined

  onCardMoved?: (boardId: string, movedCard: MovedCardDto) => void
  getAccessToken?: () => string | null
  onAccessToken?: (token: string) => void
  onUnauthorized?: () => void
}

function defaultAuthHandlers(options: HttpCardMoveAdapterOptions) {
  return {
    accessToken: options.getAccessToken ? options.getAccessToken() : useAuthStore.getState().token,
    onAccessToken:
      options.onAccessToken ?? ((token: string) => useAuthStore.setState({ token })),
    onUnauthorized:
      options.onUnauthorized ??
      (() =>
        useAuthStore.setState({
          user: null,
          token: null,
          isAuthenticated: false,
        })),
  }
}

export function createHttpCardMoveAdapter(options: HttpCardMoveAdapterOptions): CardMoveAdapter {
  return {
    async move(intent: MoveCardIntent, signal: AbortSignal): Promise<void> {
      const board = options.readBoard(intent.boardId)
      if (!board) {
        throw new CardMovePayloadError('Không tìm thấy bảng để xác định vị trí thẻ lân cận.')
      }

      if (isMockMode()) {
        return
      }

      const payload = buildMoveCardPayload(board, intent)

      const response = await apiRequest<MoveCardApiResponse>(
        `/api/cards/${encodeURIComponent(intent.cardId)}/move`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal,
        },
        defaultAuthHandlers(options),
      )

      if (response?.data && typeof response.data.position === 'string') {
        options.onCardMoved?.(intent.boardId, response.data)
      }
    },

    async loadBoard(boardId: string, signal: AbortSignal): Promise<Board> {
      if (isMockMode()) {
        const board = options.readBoard(boardId)
        if (!board) {
          throw new Error('Không tìm thấy bảng trong chế độ mock.')
        }
        return structuredClone(board)
      }

      const response = await apiRequest<LoadBoardApiResponse>(
        `/api/boards/${encodeURIComponent(boardId)}`,
        {
          method: 'GET',
          signal,
        },
        defaultAuthHandlers(options),
      )

      return parseBoardSnapshotResponse(boardId, response)
    },
  }
}

