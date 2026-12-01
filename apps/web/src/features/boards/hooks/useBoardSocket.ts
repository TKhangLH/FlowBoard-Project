import { getTabClientId } from '../../../shared/utils/tabClientId'
import { useViewPreferenceStore } from '../stores/useViewPreferenceStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useEffect } from 'react'
import { useBoardViewCache } from '../boardViewCacheState'
import { wsService } from '../../../shared/services/websocket'
import { syncBoardLabels } from '../labels/labelApi'
import { useAttachmentStore } from '../attachments/attachmentStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import { assigneeApi } from '../assignees/assigneeApi'
import { syncBoardAssigneeAvatarUrls } from '../assignees/assigneeData'
import { apiSessionRevision } from '../../auth/apiSession'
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
  const cache = useBoardViewCache()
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

    const removeOpenBoard = () => useBoardStore.setState(state => ({
      boards: state.boards.filter(board => board.id !== boardId),
      currentBoardId: state.currentBoardId === boardId ? null : state.currentBoardId,
    }))
    const memberSubscriptions = ['member:removed', 'member:role_updated'].map(event =>
      wsService.on<{ boardId: string; userId: string; role?: string }>(event, data => {
        if (!matchesBoard(data.boardId) || data.userId !== useAuthStore.getState().user?.id) return
        if (event === 'member:removed') {
          removeOpenBoard()
          return
        }
        const role = data.role
        if (role === 'Admin' || role === 'Member' || role === 'Observer') {
          useBoardStore.setState(state => ({
            boards: state.boards.map(board => board.id === boardId ? { ...board, role } : board),
          }))
        }
      })
    )
    // The event stays small even when the user's avatar is stored as an inline image.
    let active = true
    const avatarRequests = new Map<string, symbol>()
    const unsubAvatar = wsService.on<{ boardId: string; userId: string }>('member:avatar_changed', data => {
      if (!data.boardId || !matchesBoard(data.boardId) || !data.userId) return
      const session = apiSessionRevision()
      const request = Symbol()
      avatarRequests.set(data.userId, request)
      void assigneeApi.members(boardId).then(members => {
        if (!active || session !== apiSessionRevision() || avatarRequests.get(data.userId) !== request) return
        syncBoardAssigneeAvatarUrls(boardId, members.filter(member => member.id === data.userId))
      }).catch(() => {}).finally(() => {
        if (avatarRequests.get(data.userId) === request) avatarRequests.delete(data.userId)
      })
    })
    const boardSubscriptions = ['board:archived', 'board:deleted'].map(event =>
      wsService.on<{ boardId: string }>(event, data => {
        if (matchesBoard(data.boardId)) removeOpenBoard()
      })
    )
    const unsubDetails = wsService.on<{ boardId: string; cardId?: string; resource: string }>('board:details_changed', data => {
      if (!matchesBoard(data.boardId)) return
      void useArchiveStore.getState().refresh(normalizedBoardId)
      if (data.resource === 'labels') void syncBoardLabels(normalizedBoardId).catch(() => {})
      if (data.cardId) {
        cache?.activities.read(data.cardId)?.data.refreshAfterEvent()
        if (data.resource === 'checklists') cache?.checklists.read(data.cardId)?.data.refreshAfterEvent()
        const attachments = useAttachmentStore.getState()
        if (data.resource === 'attachments' && attachments.cards[data.cardId]) {
          void attachments.load(normalizedBoardId, data.cardId)
        }
      }
    })
    const commentSubscriptions = ['comment:created', 'comment:updated', 'comment:deleted'].map(event =>
      wsService.on<{ boardId: string; cardId: string }>(event, data => {
        if (!matchesBoard(data.boardId)) return
        cache?.comments.read(data.cardId)?.data.refreshAfterEvent()
        cache?.activities.read(data.cardId)?.data.refreshAfterEvent()
      })
    )
    const archiveEvents = ['card:archived', 'card:restored', 'list:archived', 'list:restored']
    const archiveSubscriptions = archiveEvents.map(event =>
      wsService.on<{ boardId?: string }>(event, data => {
        if (matchesBoard(data.boardId)) void useArchiveStore.getState().refresh(normalizedBoardId)
      })
    )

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
    const refreshViews = () => {
      cache?.columns.remove(boardId)
      void useViewPreferenceStore.getState().syncWithServer(boardId, true)
    }
    const unsubView = wsService.on<{ boardId: string; clientId?: string }>('view:changed', data => {
      if (data.boardId === boardId && data.clientId !== getTabClientId()) refreshViews()
    })
    const unsubReconnected = wsService.on('connection:reconnected', () => {
      refreshViews()
      const archive = useArchiveStore.getState()
      if (archive.boards[boardId]?.catalogReady) void archive.refresh(boardId)
      else void useBoardStore.getState().fetchBoardListsById(boardId).catch(() => {})
      void syncBoardLabels(boardId).catch(() => {})
      const store = useBoardStore.getState()
      const board = store.getBoardById(boardId)
      for (const list of board?.lists ?? []) {
        for (const card of list.cards) {
          cache?.comments.read(card.id)?.data.refreshAfterEvent()
          cache?.checklists.read(card.id)?.data.refreshAfterEvent()
          cache?.activities.read(card.id)?.data.refreshAfterEvent()
        }
      }
      if (board?.workspaceId) {
        void store.fetchBoards(board.workspaceId)
      }

    })

    // 4. Cleanup khi đổi board hoặc unmount
    return () => {
      active = false
      wsService.leaveBoard(normalizedBoardId)
      unsubCardMove()
      unsubCardUpdate()
      unsubCardDueDate()
      unsubCardCreate()
      unsubCardDelete()
      memberSubscriptions.forEach(unsubscribe => unsubscribe())
      unsubAvatar()
      boardSubscriptions.forEach(unsubscribe => unsubscribe())
      unsubDetails()
      commentSubscriptions.forEach(unsubscribe => unsubscribe())
      archiveSubscriptions.forEach(unsubscribe => unsubscribe())
      unsubListCreate()
      unsubListUpdate()
      unsubListMove()
      unsubListDelete()
      unsubView()
      unsubReconnected()
    }
  }, [boardId, cache])
}
