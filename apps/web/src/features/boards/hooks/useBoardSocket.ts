import { useEffect } from 'react'
import { wsService } from '../../../shared/services/websocket'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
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

    const normalizedBoardId = boardId.toLowerCase()

    // 1. Kết nối và tham gia phòng của Board theo chuẩn BE
    wsService.connect()
    wsService.joinBoard(normalizedBoardId)

    const matchesBoard = (payloadBoardId?: string) => {
      return !payloadBoardId || payloadBoardId.toLowerCase() === normalizedBoardId
    }

    // 2. Lắng nghe các sự kiện đồng bộ theo API Contract
    const unsubCardMove = wsService.on<CardMovedPayload>('card:moved', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteCardMove({ ...data, boardId: normalizedBoardId })
      }
    })

    const unsubCardUpdate = wsService.on<CardUpdatedPayload>('card:updated', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteCardUpdate({ ...data, boardId: normalizedBoardId })
      }
    })

    const unsubCardDueDate = wsService.on<CardUpdatedPayload>('card:due_date_updated', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteCardUpdate({ ...data, boardId: normalizedBoardId })
      }
    })

    const unsubCardCreate = wsService.on<CardCreatedPayload>('card:created', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteCardCreate({ ...data, boardId: normalizedBoardId })
      }
    })

    const unsubCardDelete = wsService.on<CardDeletedPayload>('card:deleted', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteCardDelete({ ...data, boardId: normalizedBoardId })
        const archive = useArchiveStore.getState()
        if (archive.boards[normalizedBoardId]?.catalogReady) void archive.refresh(normalizedBoardId)
      }
    })

    const unsubListCreate = wsService.on<ListCreatedPayload>('list:created', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteListCreate({ ...data, boardId: normalizedBoardId })
      }
    })

    const unsubListUpdate = wsService.on<ListUpdatedPayload>('list:updated', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteListUpdate({ ...data, boardId: normalizedBoardId })
      }
    })

    const unsubListMove = wsService.on<ListMovedPayload>('list:moved', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteListMove({ ...data, boardId: normalizedBoardId })
      }
    })

    const unsubListDelete = wsService.on<ListDeletedPayload>('list:deleted', (data) => {
      if (matchesBoard(data.boardId)) {
        useBoardStore.getState().handleRemoteListDelete({ ...data, boardId: normalizedBoardId })
      }
    })

    // 3. Khi kết nối lại thành công, tự động re-sync dữ liệu mới nhất
    const unsubReconnected = wsService.on('connection:reconnected', () => {
      const store = useBoardStore.getState()
      const board = store.getBoardById(boardId)
      if (board?.workspaceId) {
        void store.fetchBoards(board.workspaceId)
      }
      void store.fetchBoardListsById(boardId).catch(() => {})
    })

    // 4. Cleanup khi đổi board hoặc unmount
    return () => {
      wsService.leaveBoard(normalizedBoardId)
      unsubCardMove()
      unsubCardUpdate()
      unsubCardDueDate()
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
