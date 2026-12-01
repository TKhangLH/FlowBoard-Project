import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { resolveWsUrl } from '../utils/wsUrl'
import { WebSocketService } from './websocket'
import { useBoardStore } from '../../features/boards/stores/useBoardStore'
import type { Board } from '../../features/boards/types/board.types'

class MockWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3

  readyState = MockWebSocket.CONNECTING
  url: string
  sentData: string[] = []

  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: ((error: unknown) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null

  constructor(url: string) {
    this.url = url
    // Auto open in test on next tick
    setTimeout(() => {
      this.readyState = MockWebSocket.OPEN
      this.onopen?.()
    }, 10)
  }

  send(data: string) {
    this.sentData.push(data)
  }

  close(code = 1000, reason = 'Normal closure') {
    this.readyState = MockWebSocket.CLOSED
    this.onclose?.({ code, reason })
  }
}

describe('WebSocket Module & Realtime Sync', () => {
  const originalWebSocket = globalThis.WebSocket

  beforeEach(() => {
    vi.useFakeTimers()
    ;(globalThis as any).WebSocket = MockWebSocket
  })

  afterEach(() => {
    vi.useRealTimers()
    globalThis.WebSocket = originalWebSocket
  })

  describe('resolveWsUrl', () => {
    it('chuyển đổi giao thức và gắn token vào URL', () => {
      const urlWithToken = resolveWsUrl('/ws', 'test-jwt-token')
      expect(urlWithToken).toContain('?token=test-jwt-token')
      expect(urlWithToken).toMatch(/^wss?:\/\//)
    })

    it('hoạt động bình thường khi token null', () => {
      const urlWithoutToken = resolveWsUrl('/ws', null)
      expect(urlWithoutToken).not.toContain('?token=')
    })
  })

  describe('WebSocketService', () => {
    it('kết nối và quản lý room theo chuẩn BE (join_board, leave_board)', async () => {
      const ws = new WebSocketService()
      ws.connect('ws://localhost:3000/ws')
      ws.joinBoard('test-board')

      expect(ws.getActiveBoardIds()).toContain('test-board')
      expect(ws.getActiveRooms()).toContain('board:test-board')

      // Chạy timer để mock WebSocket mở
      await vi.advanceTimersByTimeAsync(20)
      expect(ws.isConnected()).toBe(true)

      // Kiểm tra leaveBoard
      ws.leaveBoard('test-board')
      expect(ws.getActiveBoardIds()).not.toContain('test-board')

      ws.disconnect()
      expect(ws.isConnected()).toBe(false)
    })

    it('gửi đúng định dạng type: join_board và leave_board', async () => {
      const ws = new WebSocketService()
      ws.connect('ws://localhost:3000/ws')
      await vi.advanceTimersByTimeAsync(20)

      const socket = (ws as any).socket as MockWebSocket
      ws.joinBoard('b-123')
      expect(socket.sentData).toContain(JSON.stringify({ type: 'join_board', boardId: 'b-123' }))

      ws.leaveBoard('b-123')
      expect(socket.sentData).toContain(JSON.stringify({ type: 'leave_board', boardId: 'b-123' }))

      ws.disconnect()
    })

    it('lắng nghe và phát tán sự kiện (event bus) theo chuẩn message.type và message.payload của BE', async () => {
      const ws = new WebSocketService()
      const handler = vi.fn()

      const unsubscribe = ws.on('card:created', handler)

      // Giả lập message từ WebSocket Gateway của BE
      const beMessage = {
        eventId: 'evt-1',
        type: 'card:created',
        boardId: 'b-1',
        payload: {
          card: { id: 'c-1', title: 'Thẻ BE' },
        },
      }

      ws.connect('ws://localhost:3000/ws')
      await vi.advanceTimersByTimeAsync(20)
      ;(ws as any).socket.onmessage({ data: JSON.stringify(beMessage) })

      expect(handler).toHaveBeenCalledWith(
        expect.objectContaining({
          card: { id: 'c-1', title: 'Thẻ BE' },
          boardId: 'b-1',
        })
      )

      unsubscribe()
      ws.disconnect()
    })

    it('tự động lên lịch reconnect khi rớt kết nối', async () => {
      const ws = new WebSocketService()
      const scheduleSpy = vi.spyOn(ws, 'scheduleReconnect')

      ws.connect('ws://localhost:3000/ws')
      await vi.advanceTimersByTimeAsync(20)

      // Giả lập rớt mạng đóng kết nối với code 1006 (Abnormal)
      ;(ws as any).socket?.close(1006, 'Abnormal')

      expect(scheduleSpy).toHaveBeenCalled()
      ws.disconnect()
    })

    it('Jitter Case 1: Dao động ngẫu nhiên trong khoảng +-20% [80% - 120%]', () => {
      const ws = new WebSocketService()
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')

      // Khi Math.random() = 0 -> hệ số = 0.8 -> delay = 1000 * 0.8 = 800ms
      vi.spyOn(Math, 'random').mockReturnValue(0)
      ws.scheduleReconnect()
      expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 800)

      // Khi Math.random() = 1 -> hệ số = 1.2 -> delay = 1500 * 1.2 = 1800ms (lần 2: attempts = 1 -> backoff = 1500)
      vi.spyOn(Math, 'random').mockReturnValue(1)
      ws.scheduleReconnect()
      expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 1800)

      // Khi Math.random() = 0.5 -> hệ số = 1.0 -> delay = 2250 * 1.0 = 2250ms (lần 3: attempts = 2 -> backoff = 2250)
      vi.spyOn(Math, 'random').mockReturnValue(0.5)
      ws.scheduleReconnect()
      expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 2250)

      ws.disconnect()
    })

    it('Jitter Case 2: Phân tán thời gian kết nối giữa các client khác nhau (không bị trùng)', () => {
      const clientA = new WebSocketService()
      const clientB = new WebSocketService()
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')

      // Client A sinh ra random 0.1 -> delay = 1000 * (0.8 + 0.1 * 0.4) = 840ms
      vi.spyOn(Math, 'random').mockReturnValue(0.1)
      clientA.scheduleReconnect()
      const delayA = setTimeoutSpy.mock.calls[setTimeoutSpy.mock.calls.length - 1][1]

      // Client B sinh ra random 0.8 -> delay = 1000 * (0.8 + 0.8 * 0.4) = 1120ms
      vi.spyOn(Math, 'random').mockReturnValue(0.8)
      clientB.scheduleReconnect()
      const delayB = setTimeoutSpy.mock.calls[setTimeoutSpy.mock.calls.length - 1][1]

      expect(delayA).toBe(840)
      expect(delayB).toBe(1120)
      expect(delayA).not.toBe(delayB)

      clientA.disconnect()
      clientB.disconnect()
    })

    it('Jitter Case 3: Exponential Backoff tăng theo hàm mũ và bị chặn ở mức tối đa 30s', () => {
      const ws = new WebSocketService()
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
      // Giữ random cố định ở 0.5 (hệ số 1.0) để đo chính xác giá trị backoff
      vi.spyOn(Math, 'random').mockReturnValue(0.5)

      // Lần 1 (attempts = 0): 1000ms
      ws.scheduleReconnect()
      expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 1000)

      // Lần 2 (attempts = 1): 1000 * 1.5 = 1500ms
      ws.scheduleReconnect()
      expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 1500)

      // Lần 3 (attempts = 2): 1500 * 1.5 = 2250ms
      ws.scheduleReconnect()
      expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 2250)

      // Giả lập thử lại nhiều lần (attempts >= 15) để kiểm tra mức trần tối đa 30s
      for (let i = 0; i < 15; i++) {
        ws.scheduleReconnect()
      }
      // Dù thử nhiều lần thì delay tối đa vẫn là 30000ms (30s)
      expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 30000)

      ws.disconnect()
    })

    it('Không tự động reconnect khi gặp mã lỗi xác thực chuẩn BE 4401 hoặc 4403', async () => {
      const ws = new WebSocketService()
      const scheduleSpy = vi.spyOn(ws, 'scheduleReconnect')

      ws.connect('ws://localhost:3000/ws')
      await vi.advanceTimersByTimeAsync(20)

      // Đóng kết nối với mã lỗi 4401 (Token hết hạn)
      ;(ws as any).socket?.close(4401, 'Unauthorized')
      expect(scheduleSpy).not.toHaveBeenCalled()

      // Thử tiếp với mã lỗi 4403 (Bị xóa khỏi Board)
      ws.connect('ws://localhost:3000/ws')
      await vi.advanceTimersByTimeAsync(20)
      ;(ws as any).socket?.close(4403, 'Forbidden')
      expect(scheduleSpy).not.toHaveBeenCalled()

      ws.disconnect()
    })
  })

  describe('useBoardStore remote handlers', () => {
    const testBoardId = 'board-realtime-test'
    const initialBoard: Board = {
      id: testBoardId,
      name: 'Test Board',
      workspaceId: 'ws-test',
      lists: [
        {
          id: 'list-1',
          title: 'Cần làm',
          cards: [
            { id: 'card-1', title: 'Thẻ 1' },
            { id: 'card-2', title: 'Thẻ 2' },
          ],
        },
        {
          id: 'list-2',
          title: 'Đang làm',
          cards: [],
        },
      ],
    }

    beforeEach(() => {
      useBoardStore.setState({
        boards: [initialBoard],
        currentBoardId: testBoardId,
      })
    })

    it('handleRemoteCardMove: di chuyển thẻ giữa các danh sách', () => {
      useBoardStore.getState().handleRemoteCardMove({
        boardId: testBoardId,
        cardId: 'card-1',
        sourceListId: 'list-1',
        targetListId: 'list-2',
        newPosition: 0,
      })

      const board = useBoardStore.getState().getBoardById(testBoardId)
      expect(board?.lists.find((l) => l.id === 'list-1')?.cards).toHaveLength(1)
      expect(board?.lists.find((l) => l.id === 'list-2')?.cards).toHaveLength(1)
      expect(board?.lists.find((l) => l.id === 'list-2')?.cards[0].id).toBe('card-1')
    })

    it('handleRemoteCardMove theo chuẩn BE payload { card, fromListId, toListId }', () => {
      useBoardStore.getState().handleRemoteCardMove({
        boardId: testBoardId,
        fromListId: 'list-1',
        toListId: 'list-2',
        card: { id: 'card-1', title: 'Thẻ 1 Di Chuyển BE', position: '0|100000:' },
      })

      const board = useBoardStore.getState().getBoardById(testBoardId)
      expect(board?.lists.find((l) => l.id === 'list-1')?.cards).toHaveLength(1)
      const list2 = board?.lists.find((l) => l.id === 'list-2')
      expect(list2?.cards).toHaveLength(1)
      expect(list2?.cards[0].id).toBe('card-1')
      expect(list2?.cards[0].title).toBe('Thẻ 1 Di Chuyển BE')
    })

    it('places a remote move between its neighbors using the server ordering key', () => {
      useBoardStore.setState({ boards: [{ ...initialBoard, lists: [
        initialBoard.lists[0],
        { ...initialBoard.lists[1], cards: [
          { id: 'first', title: 'First', position: 'a0' },
          { id: 'last', title: 'Last', position: 'a2' },
        ] },
      ] }] })
      useBoardStore.getState().handleRemoteCardMove({
        boardId: testBoardId, fromListId: 'list-1', toListId: 'list-2',
        card: { id: 'card-1', title: 'Moved', position: 'a1' },
      })
      expect(useBoardStore.getState().getBoardById(testBoardId)?.lists[1].cards.map(card => card.id))
        .toEqual(['first', 'card-1', 'last'])
    })

    it('ignores an event for another board even when a board is active', () => {
      useBoardStore.getState().handleRemoteCardDelete({ boardId: 'another-board', cardId: 'card-1' })
      expect(useBoardStore.getState().getBoardById(testBoardId)?.lists[0].cards).toHaveLength(2)
    })

    it('handleRemoteCardUpdate: cập nhật thuộc tính thẻ', () => {
      useBoardStore.getState().handleRemoteCardUpdate({
        boardId: testBoardId,
        cardId: 'card-1',
        updates: { title: 'Tiêu đề đã đổi' },
      })

      const board = useBoardStore.getState().getBoardById(testBoardId)
      const card = board?.lists[0].cards.find((c) => c.id === 'card-1')
      expect(card?.title).toBe('Tiêu đề đã đổi')
    })

    it('handleRemoteCardCreate: chèn thẻ mới vào danh sách', () => {
      useBoardStore.getState().handleRemoteCardCreate({
        boardId: testBoardId,
        listId: 'list-1',
        card: { id: 'card-3', title: 'Thẻ mới tạo' },
      })

      const board = useBoardStore.getState().getBoardById(testBoardId)
      const list = board?.lists.find((l) => l.id === 'list-1')
      expect(list?.cards.some((c) => c.id === 'card-3')).toBe(true)
    })

    it('handleRemoteCardDelete: xóa thẻ khỏi danh sách', () => {
      useBoardStore.getState().handleRemoteCardDelete({
        boardId: testBoardId,
        cardId: 'card-1',
        listId: 'list-1',
      })

      const board = useBoardStore.getState().getBoardById(testBoardId)
      const list = board?.lists.find((l) => l.id === 'list-1')
      expect(list?.cards.some((c) => c.id === 'card-1')).toBe(false)
    })

    it('handleRemoteListCreate & handleRemoteListDelete: thêm và xóa danh sách', () => {
      useBoardStore.getState().handleRemoteListCreate({
        boardId: testBoardId,
        list: { id: 'list-3', title: 'Hoàn thành', cards: [] },
      })

      let board = useBoardStore.getState().getBoardById(testBoardId)
      expect(board?.lists).toHaveLength(3)

      useBoardStore.getState().handleRemoteListDelete({
        boardId: testBoardId,
        listId: 'list-3',
      })

      board = useBoardStore.getState().getBoardById(testBoardId)
      expect(board?.lists).toHaveLength(2)
    })
  })
})
