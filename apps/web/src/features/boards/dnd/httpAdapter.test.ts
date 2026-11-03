import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import { ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import { createMoveController } from './controller'
import {
  buildMoveCardPayload,
  CardMovePayloadError,
  createHttpCardMoveAdapter,
  parseBoardSnapshotResponse,
} from './httpAdapter'
import { intentAt, projectMove } from './model'
import { boardMoveController } from './storePort'

const BOARD_ID = '00000000-0000-4000-8000-000000000001'
const LIST_TODO = '11111111-1111-4111-8111-111111111111'
const LIST_DOING = '22222222-2222-4222-8222-222222222222'
const LIST_EMPTY = '33333333-3333-4333-8333-333333333333'

const CARD_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CARD_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const CARD_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const CARD_D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

function createSampleBoard(): Board {
  return {
    id: BOARD_ID,
    workspaceId: 'ws-1',
    name: 'FlowBoard Sprint',
    role: 'Member',
    lists: [
      {
        id: LIST_TODO,
        title: 'Cần làm',
        cards: [
          { id: CARD_A, title: 'Thẻ A', position: 'a0' },
          { id: CARD_B, title: 'Thẻ B', position: 'a1' },
          { id: CARD_C, title: 'Thẻ C', position: 'a2' },
        ],
      },
      {
        id: LIST_DOING,
        title: 'Đang làm',
        cards: [{ id: CARD_D, title: 'Thẻ D', position: 'a0' }],
      },
      {
        id: LIST_EMPTY,
        title: 'Trống',
        cards: [],
      },
    ],
  }
}

describe('PBI-012: HTTP Adapter & Payload Mapping (PATCH /api/cards/:id/move)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    useAuthStore.setState({
      user: { id: 'user-1', email: 'member@flowboard.local', name: 'Member' },
      token: 'initial-access-token',
      isAuthenticated: true,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('1. Mapping MoveCardIntent sang HTTP payload (buildMoveCardPayload)', () => {
    it('kéo thẻ vào cột rỗng: gửi prevKey = null, nextKey = null', () => {
      const board = createSampleBoard()
      const intent = intentAt(board, CARD_A, LIST_EMPTY, 0)!
      const projected = projectMove(board, intent)!

      const payload = buildMoveCardPayload(projected, intent)
      expect(payload).toEqual({
        targetListId: LIST_EMPTY,
        prevKey: null,
        nextKey: null,
      })
    })

    it('kéo thẻ lên đầu cột (trước thẻ đầu tiên): gửi prevKey = null, nextKey = position của thẻ sau', () => {
      const board = createSampleBoard()
      // Kéo CARD_C lên đầu LIST_TODO (trước CARD_A có position 'a0')
      const intent = intentAt(board, CARD_C, LIST_TODO, 0)!
      const projected = projectMove(board, intent)!

      const payload = buildMoveCardPayload(projected, intent)
      expect(payload).toEqual({
        targetListId: LIST_TODO,
        prevKey: null,
        nextKey: 'a0',
      })
      // Đảm bảo không gửi ID thẻ vào nextKey
      expect(payload.nextKey).not.toBe(CARD_A)
    })

    it('kéo thẻ xuống cuối cột (sau thẻ cuối cùng): gửi prevKey = position của thẻ trước, nextKey = null', () => {
      const board = createSampleBoard()
      // Kéo CARD_A xuống cuối LIST_TODO (sau CARD_C có position 'a2')
      const intent = intentAt(board, CARD_A, LIST_TODO, 2)!
      const projected = projectMove(board, intent)!

      const payload = buildMoveCardPayload(projected, intent)
      expect(payload).toEqual({
        targetListId: LIST_TODO,
        prevKey: 'a2',
        nextKey: null,
      })
      expect(payload.prevKey).not.toBe(CARD_C)
    })

    it('kéo thẻ vào giữa hai thẻ: gửi prevKey và nextKey là position của hai thẻ lân cận', () => {
      const board = createSampleBoard()
      // Kéo CARD_C vào giữa CARD_A ('a0') và CARD_B ('a1')
      const intent = intentAt(board, CARD_C, LIST_TODO, 1)!
      const projected = projectMove(board, intent)!

      const payload = buildMoveCardPayload(projected, intent)
      expect(payload).toEqual({
        targetListId: LIST_TODO,
        prevKey: 'a0',
        nextKey: 'a1',
      })
    })

    it('chặn và ném CardMovePayloadError (status 400) khi thẻ lân cận thiếu position', () => {
      const board = createSampleBoard()
      delete board.lists[0].cards[0].position // Xóa position của CARD_A
      const intent = intentAt(board, CARD_B, LIST_TODO, 1)!

      expect(() => buildMoveCardPayload(board, intent)).toThrowError(CardMovePayloadError)
      expect(() => buildMoveCardPayload(board, intent)).toThrowError(
        /previousCardId.*chưa có position/,
      )
    })

    it('chặn khi prevKey >= nextKey hoặc trùng nhau theo contract BE', () => {
      const board = createSampleBoard()
      board.lists[0].cards[0].position = 'a1'
      board.lists[0].cards[1].position = 'a1'
      const intent = intentAt(board, CARD_C, LIST_TODO, 1)!

      expect(() => buildMoveCardPayload(board, intent)).toThrowError(
        'prevKey và nextKey không được trùng nhau',
      )

      board.lists[0].cards[0].position = 'a2'
      board.lists[0].cards[1].position = 'a0'
      expect(() => buildMoveCardPayload(board, intent)).toThrowError(
        'prevKey phải nhỏ hơn nextKey',
      )
    })

    it('chặn khi previousCardId hoặc nextCardId không khớp với thứ tự thực tế trong cột đích', () => {
      const board = createSampleBoard()
      const intent = intentAt(board, CARD_A, LIST_DOING, 0)!

      expect(() =>
        buildMoveCardPayload(board, { ...intent, previousCardId: CARD_B }),
      ).toThrowError(/previousCardId/)

      expect(() =>
        buildMoveCardPayload(board, { ...intent, nextCardId: 'missing-card' }),
      ).toThrowError(/nextCardId/)
    })
  })

  describe('2. Thực thi HTTP Adapter (apiRequest, AbortSignal, Auth Refresh & Error handling)', () => {
    it('gửi đúng PATCH /api/cards/:id/move kèm AbortSignal, Bearer token và cập nhật position mới từ BE', async () => {
      let currentBoard = createSampleBoard()
      const intent = intentAt(currentBoard, CARD_C, LIST_TODO, 1)!
      currentBoard = projectMove(currentBoard, intent)!

      const fetchSpy = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
        return new Response(
          JSON.stringify({
            data: {
              id: CARD_C,
              listId: LIST_TODO,
              title: 'Thẻ C',
              position: 'a0V',
              createdAt: '2026-11-03T00:00:00.000Z',
              updatedAt: '2026-11-03T00:01:00.000Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      })
      vi.stubGlobal('fetch', fetchSpy)

      const onCardMoved = vi.fn()
      const adapter = createHttpCardMoveAdapter({
        readBoard: () => currentBoard,
        onCardMoved,
      })

      const abortController = new AbortController()
      await adapter.move(intent, abortController.signal)

      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const [url, requestInit] = fetchSpy.mock.calls[0]
      expect(url).toBe(`/api/cards/${CARD_C}/move`)
      expect(requestInit?.method).toBe('PATCH')
      expect(requestInit?.signal).toBe(abortController.signal)
      expect(new Headers(requestInit?.headers).get('Authorization')).toBe(
        'Bearer initial-access-token',
      )
      expect(JSON.parse(String(requestInit?.body))).toEqual({
        targetListId: LIST_TODO,
        prevKey: 'a0',
        nextKey: 'a1',
      })
      expect(onCardMoved).toHaveBeenCalledWith(
        BOARD_ID,
        expect.objectContaining({ id: CARD_C, position: 'a0V' }),
      )
    })

    it('tự động refresh token khi gặp 401 và gọi lại PATCH /api/cards/:id/move với token mới', async () => {
      const board = createSampleBoard()
      const intent = intentAt(board, CARD_A, LIST_EMPTY, 0)!

      const fetchSpy = vi
        .fn()
        // Lần 1: PATCH trả 401
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'Token expired' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        // Lần 2: POST /api/auth/refresh trả accessToken mới
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ accessToken: 'refreshed-access-token' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        // Lần 3: PATCH lại với token mới thành công
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: {
                id: CARD_A,
                listId: LIST_EMPTY,
                title: 'Thẻ A',
                position: 'a0',
                createdAt: '2026-11-03T00:00:00.000Z',
                updatedAt: '2026-11-03T00:01:00.000Z',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      vi.stubGlobal('fetch', fetchSpy)

      const adapter = createHttpCardMoveAdapter({
        readBoard: () => board,
      })

      await adapter.move(intent, new AbortController().signal)

      expect(useAuthStore.getState().token).toBe('refreshed-access-token')
      expect(fetchSpy).toHaveBeenCalledTimes(3)
      expect(new Headers(fetchSpy.mock.calls[2][1]?.headers).get('Authorization')).toBe(
        'Bearer refreshed-access-token',
      )
    })

    it('xóa phiên đăng nhập (onUnauthorized) và ném ApiError 401 khi refresh thất bại', async () => {
      const board = createSampleBoard()
      const intent = intentAt(board, CARD_A, LIST_EMPTY, 0)!

      const fetchSpy = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'Phiên đăng nhập hết hạn' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
      vi.stubGlobal('fetch', fetchSpy)

      const adapter = createHttpCardMoveAdapter({
        readBoard: () => board,
      })

      await expect(adapter.move(intent, new AbortController().signal)).rejects.toMatchObject({
        name: 'ApiError',
        status: 401,
      })
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().user).toBeNull()
    })
  })

  describe('3. Tích hợp createMoveController + createHttpCardMoveAdapter & Kiểm tra loadBoard()', () => {
    it('tích hợp hoàn chỉnh: loadBoard nạp position + role, move gửi prevKey/nextKey và đồng bộ lại từ server', async () => {
      let localBoard: Board | undefined = createSampleBoard()
      let serverSnapshot = structuredClone(localBoard)

      const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'GET' && url === `/api/boards/${BOARD_ID}`) {
          return new Response(JSON.stringify({ data: serverSnapshot }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }

        if (method === 'PATCH' && url === `/api/cards/${CARD_C}/move`) {
          const body = JSON.parse(String(init?.body)) as {
            targetListId: string
            prevKey: string | null
            nextKey: string | null
          }
          expect(body).toEqual({
            targetListId: LIST_TODO,
            prevKey: 'a0',
            nextKey: 'a1',
          })

          // Cập nhật server snapshot với position mới 'a0V'
          serverSnapshot = {
            ...serverSnapshot,
            lists: serverSnapshot.lists.map((list) =>
              list.id === LIST_TODO
                ? {
                    ...list,
                    cards: [
                      { id: CARD_A, title: 'Thẻ A', position: 'a0' },
                      { id: CARD_C, title: 'Thẻ C', position: 'a0V' },
                      { id: CARD_B, title: 'Thẻ B', position: 'a1' },
                    ],
                  }
                : list,
            ),
          }

          return new Response(
            JSON.stringify({
              data: {
                id: CARD_C,
                listId: LIST_TODO,
                title: 'Thẻ C',
                position: 'a0V',
                createdAt: '2026-11-03T00:00:00.000Z',
                updatedAt: '2026-11-03T00:01:00.000Z',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }

        throw new ApiError('Not found', 404)
      })
      vi.stubGlobal('fetch', fetchSpy)

      const adapter = createHttpCardMoveAdapter({
        readBoard: (id) => (localBoard?.id === id ? localBoard : undefined),
      })

      const controller = createMoveController(
        {
          read: (id) => (localBoard?.id === id ? localBoard : undefined),
          update: (id, updater) => {
            if (localBoard?.id === id) localBoard = updater(localBoard)
          },
          session: () => useAuthStore.getState().user,
        },
        adapter,
      )

      await controller.open(BOARD_ID)
      expect(controller.canMove(BOARD_ID)).toBe(true)

      const intent = intentAt(localBoard!, CARD_C, LIST_TODO, 1)!
      const moved = await controller.move(intent)

      expect(moved).toBe(true)
      expect(localBoard!.lists[0].cards.map((c) => ({ id: c.id, position: c.position }))).toEqual([
        { id: CARD_A, position: 'a0' },
        { id: CARD_C, position: 'a0V' },
        { id: CARD_B, position: 'a1' },
      ])
    })

    it('rollback thứ tự thẻ khi PATCH /api/cards/:id/move trả lỗi 403 Forbidden và khóa kéo-thả', async () => {
      let localBoard: Board | undefined = createSampleBoard()
      const serverSnapshot = structuredClone(localBoard)

      const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (method === 'GET' && url === `/api/boards/${BOARD_ID}`) {
          return new Response(JSON.stringify({ data: serverSnapshot }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(
          JSON.stringify({ code: 'FORBIDDEN', message: 'Không đủ quyền thực hiện thao tác.' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        )
      })
      vi.stubGlobal('fetch', fetchSpy)

      const adapter = createHttpCardMoveAdapter({
        readBoard: () => localBoard,
      })
      const controller = createMoveController(
        {
          read: () => localBoard,
          update: (_, updater) => {
            if (localBoard) localBoard = updater(localBoard)
          },
          session: () => useAuthStore.getState().user,
        },
        adapter,
      )

      await controller.open(BOARD_ID)
      const intent = intentAt(localBoard!, CARD_A, LIST_EMPTY, 0)!
      const ok = await controller.move(intent)

      expect(ok).toBe(false)
      expect(localBoard!.lists[0].cards.map((c) => c.id)).toEqual([CARD_A, CARD_B, CARD_C])
      expect(localBoard!.lists[2].cards).toEqual([])
      expect(controller.getState(BOARD_ID).phase).toBe('blocked')
      expect(controller.getState(BOARD_ID).message).toBe('Bạn không còn quyền di chuyển thẻ.')
    })

    it('chặn loadBoard khi GET /api/boards/:boardId chỉ trả { id, name } (thiếu lists và role)', () => {
      expect(() =>
        parseBoardSnapshotResponse(BOARD_ID, {
          data: { id: BOARD_ID, name: 'Chỉ có id và name từ memberApi' },
        }),
      ).toThrowError(/lists/)
    })

    it('storePort.boardMoveController thực thi luồng thật: open -> GET /api/boards/:boardId -> move -> PATCH /api/cards/:id/move -> GET đồng bộ lại store', async () => {
      const initialBoard = createSampleBoard()
      useBoardStore.setState({ boards: [initialBoard] })

      let serverSnapshot = structuredClone(initialBoard)

      const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'GET' && url === `/api/boards/${BOARD_ID}`) {
          return new Response(JSON.stringify({ data: serverSnapshot }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }

        if (method === 'PATCH' && url === `/api/cards/${CARD_A}/move`) {
          const body = JSON.parse(String(init?.body)) as {
            targetListId: string
            prevKey: string | null
            nextKey: string | null
          }
          expect(body).toEqual({
            targetListId: LIST_DOING,
            prevKey: 'a0',
            nextKey: null,
          })

          serverSnapshot = {
            ...serverSnapshot,
            lists: serverSnapshot.lists.map((list) => {
              if (list.id === LIST_TODO) {
                return {
                  ...list,
                  cards: list.cards.filter((c) => c.id !== CARD_A),
                }
              }
              if (list.id === LIST_DOING) {
                return {
                  ...list,
                  cards: [
                    ...list.cards,
                    { id: CARD_A, title: 'Thẻ A', position: 'a1' },
                  ],
                }
              }
              return list
            }),
          }

          return new Response(
            JSON.stringify({
              data: {
                id: CARD_A,
                listId: LIST_DOING,
                title: 'Thẻ A',
                position: 'a1',
                createdAt: '2026-11-03T00:00:00.000Z',
                updatedAt: '2026-11-03T00:02:00.000Z',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }

        throw new ApiError('Not found', 404)
      })
      vi.stubGlobal('fetch', fetchSpy)

      await boardMoveController.open(BOARD_ID)
      expect(boardMoveController.canMove(BOARD_ID)).toBe(true)

      const currentBoard = useBoardStore.getState().getBoardById(BOARD_ID)!
      const intent = intentAt(currentBoard, CARD_A, LIST_DOING, 1)!
      const moved = await boardMoveController.move(intent)

      expect(moved).toBe(true)
      const updatedBoard = useBoardStore.getState().getBoardById(BOARD_ID)!
      expect(updatedBoard.lists[0].cards.map((c) => ({ id: c.id, position: c.position }))).toEqual([
        { id: CARD_B, position: 'a1' },
        { id: CARD_C, position: 'a2' },
      ])
      expect(updatedBoard.lists[1].cards.map((c) => ({ id: c.id, position: c.position }))).toEqual([
        { id: CARD_D, position: 'a0' },
        { id: CARD_A, position: 'a1' },
      ])
      expect(fetchSpy).toHaveBeenCalledTimes(3)
      boardMoveController.close(BOARD_ID)
    })

    it('storePort.boardMoveController tương thích chế độ mock (isMockMode = true) không gọi fetch mạng', async () => {
      vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
      const fetchSpy = vi.fn()
      vi.stubGlobal('fetch', fetchSpy)

      const mockBoard = createSampleBoard()
      useBoardStore.setState({ boards: [mockBoard] })

      await boardMoveController.open(BOARD_ID)
      expect(boardMoveController.canMove(BOARD_ID)).toBe(true)

      const intent = intentAt(useBoardStore.getState().getBoardById(BOARD_ID)!, CARD_A, LIST_EMPTY, 0)!
      const moved = await boardMoveController.move(intent)

      expect(moved).toBe(true)
      expect(useBoardStore.getState().getBoardById(BOARD_ID)!.lists[2].cards[0].id).toBe(CARD_A)
      expect(fetchSpy).not.toHaveBeenCalled()
      boardMoveController.close(BOARD_ID)
    })
  })
})

