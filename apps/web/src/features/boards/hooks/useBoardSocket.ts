import { useEffect } from 'react'
import { wsService } from '../../../shared/services/websocket'
import { useBoardStore } from '../stores/useBoardStore'
import { isMockMode } from '../../../dataMode'
import type {
  CardCreatedPayload,
  CardDeletedPayload,
  CardMovedPayload,
  CardUpdatedPayload,
  ListCreatedPayload,
  ListDeletedPayload,
  ListMovedPayload,
  ListUpdatedPayload,
} from '../types/websocket.types'

export function useBoardSocket(boardId: string | null | undefined) {
  useEffect(() => {
    if (!boardId || isMockMode()) return

    // 1. Kết nối và tham gia room của Board
    wsService.connect()
    const room = `board:${boardId}`
    wsService.joinRoom(room)

    // 2. Lắng nghe các sự kiện đồng bộ
    const unsubCardMove = wsService.on<CardMovedPayload>('card:moved', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteCardMove(data)
      }
    })

    const unsubCardUpdate = wsService.on<CardUpdatedPayload>('card:updated', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteCardUpdate(data)
      }
    })

    const unsubCardCreate = wsService.on<CardCreatedPayload>('card:created', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteCardCreate(data)
      }
    })

    const unsubCardDelete = wsService.on<CardDeletedPayload>('card:deleted', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteCardDelete(data)
      }
    })

    const unsubListCreate = wsService.on<ListCreatedPayload>('list:created', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteListCreate(data)
      }
    })

    const unsubListUpdate = wsService.on<ListUpdatedPayload>('list:updated', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteListUpdate(data)
      }
    })

    const unsubListMove = wsService.on<ListMovedPayload>('list:moved', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteListMove(data)
      }
    })

    const unsubListDelete = wsService.on<ListDeletedPayload>('list:deleted', (data) => {
      if (data.boardId === boardId) {
        useBoardStore.getState().handleRemoteListDelete(data)
      }
    })

    // 3. Khi kết nối lại thành công, tự động re-sync dữ liệu mới nhất
    const unsubReconnected = wsService.on('connection:reconnected', () => {
      const board = useBoardStore.getState().getBoardById(boardId)
      if (board?.workspaceId) {
        void useBoardStore.getState().fetchBoards(board.workspaceId)
      }
    })

    // 4. Cleanup khi đổi board hoặc unmount
    return () => {
      wsService.leaveRoom(room)
      unsubCardMove()
      unsubCardUpdate()
      unsubCardCreate()
      unsubCardDelete()
      unsubListCreate()
      unsubListUpdate()
      unsubListMove()
      unsubListDelete()
      unsubReconnected()
    }
  }, [boardId])
}
