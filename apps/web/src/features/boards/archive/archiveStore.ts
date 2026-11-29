import { create } from 'zustand'
import { ApiError } from '../../../api'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'
import { getTableSessionRevision, subscribeTableSession, tableRequest } from '../table/tableApi'
import { deleteArchivedCard, patchArchived, readActiveBoard, readArchived, type ArchivedItems } from './archiveApi'
import { coverReadRevision, preserveNewerCovers } from '../attachments/attachmentCoverState'
import { BOARD_DATA_FRESH_MS } from '../boardViewCacheState'

export interface ArchiveState {
  data?: ArchivedItems
  loading: boolean
  pending: boolean
  deletingCardId?: string
  needsRefresh: boolean
  error: string | null
  revision: number
  catalogReady: boolean
  refreshedAt?: number
}
const initial: ArchiveState = { loading: false, pending: false, needsRefresh: false, error: null, revision: 0, catalogReady: false }
interface ArchiveStore {
  boards: Record<string, ArchiveState>
  refresh: (boardId: string, options?: { ifStale: boolean }) => Promise<void>
  mutate: (boardId: string, kind: 'card' | 'list', id: string, archived: boolean) => Promise<void>
  deleteCard: (boardId: string, cardId: string) => Promise<void>
}
const versions = new Map<string, number>()
const forbidden = 'Bạn không có quyền thực hiện thao tác này.'
export const useArchiveStore = create<ArchiveStore>((set, get) => {
  const update = (id: string, patch: Partial<ArchiveState>) => set(state => ({
    boards: { ...state.boards, [id]: { ...initial, ...state.boards[id], ...patch } },
  }))
  return {
    boards: {},
    refresh: async (boardId, options) => {
      const state = get().boards[boardId]
      if (state?.pending) return
      if (options?.ifStale && state) {
        if (state.loading) return
        if (state.catalogReady && !state.error && !state.needsRefresh &&
          state.refreshedAt !== undefined && Date.now() - state.refreshedAt < BOARD_DATA_FRESH_MS) return
      }
      const version = (versions.get(boardId) ?? 0) + 1
      versions.set(boardId, version)
      const session = getTableSessionRevision()
      const current = () => versions.get(boardId) === version && getTableSessionRevision() === session
      update(boardId, { loading: true, error: null })
      const coverRevision = coverReadRevision()
      try {
        const signal = AbortSignal.timeout(15_000)
        const [lists, data] = await Promise.all([
          readActiveBoard(boardId, (path, init) => tableRequest(path, { ...init, signal })), readArchived(boardId, signal),
        ])
        if (!current()) return
        useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id === boardId ? { ...board, lists: preserveNewerCovers(lists, coverRevision) } : board) }))
        update(boardId, { data, loading: false, needsRefresh: false, catalogReady: true, refreshedAt: Date.now(), revision: (get().boards[boardId]?.revision ?? 0) + 1 })
      } catch (error) {
        if (!current()) return
        update(boardId, { loading: false, error: error instanceof ApiError && error.status === 403 ? forbidden
          : 'Không thể làm mới dữ liệu Board và mục đã lưu trữ. Vui lòng thử lại bước đọc dữ liệu.' })
      }
    },
    deleteCard: async (boardId, cardId) => {
      const state = get().boards[boardId] ?? initial
      if (state.pending || state.loading || state.needsRefresh) throw new Error('Dữ liệu đang được cập nhật. Vui lòng thử lại.')
      const role = normalizeBoardRole(useBoardStore.getState().getBoardById(boardId)?.role)
      if (!canBoard(role, 'card:delete')) throw new Error(forbidden)
      if (!state.data?.cards.some(card => card.id === cardId && card.isArchived)) {
        throw new Error('Hãy lưu trữ thẻ trước khi xóa vĩnh viễn.')
      }
      const session = getTableSessionRevision()
      update(boardId, { pending: true, deletingCardId: cardId, error: null })
      try {
        await deleteArchivedCard(cardId)
      } catch (error) {
        if (session !== getTableSessionRevision()) throw error
        update(boardId, { pending: false, deletingCardId: undefined })
        if (error instanceof DOMException && error.name === 'TimeoutError') {
          update(boardId, { needsRefresh: true })
          void get().refresh(boardId)
          throw new Error('Máy chủ phản hồi chậm. Hãy kiểm tra danh sách lưu trữ trước khi thử xóa lại.')
        }
        throw error
      }
      if (session !== getTableSessionRevision()) return
      update(boardId, {
        data: { ...state.data, cards: state.data.cards.filter(card => card.id !== cardId) },
        pending: false,
        deletingCardId: undefined,
        needsRefresh: true,
      })
      void get().refresh(boardId)
    },
    mutate: async (boardId, kind, id, archived) => {
      const state = get().boards[boardId] ?? initial
      if (state.pending || state.loading || state.needsRefresh) return
      const board = useBoardStore.getState().getBoardById(boardId)
      if (!archived && kind === 'card') {
        const listId = state.data?.cards.find(card => card.id === id)?.listId
        const archivedParent = state.data?.lists.find(list => list.id === listId)
        if (archivedParent) {
          update(boardId, { error: `Không thể khôi phục thẻ khi danh sách "${archivedParent.title}" vẫn đang được lưu trữ.` })
          return
        }
      }
      if (!canBoard(normalizeBoardRole(board?.role), kind === 'card' ? 'card:update' : 'list:update')) {
        update(boardId, { error: forbidden })
        return
      }
      const session = getTableSessionRevision()
      update(boardId, { pending: true, error: null })
      try {
        await patchArchived(boardId, kind, id, archived)
      } catch (error) {
        if (session !== getTableSessionRevision()) return
        update(boardId, { pending: false, error: error instanceof ApiError && error.status === 403 ? forbidden
          : !archived && kind === 'card' && error instanceof ApiError && error.status === 404 && error.code === 'LIST_NOT_FOUND'
            ? 'Không thể khôi phục thẻ. List ban đầu không còn tồn tại.'
            : archived ? 'Đã xảy ra lỗi trong quá trình lưu trữ. Vui lòng thử lại sau.'
              : 'Đã xảy ra lỗi trong quá trình khôi phục. Vui lòng thử lại sau.' })
        return
      }
      if (session !== getTableSessionRevision()) return
      // Keep PATCH success separate from reads. All retries below are GET only.
      update(boardId, { pending: false, needsRefresh: true })
      await get().refresh(boardId)
    },
  }
})
subscribeTableSession(() => {
  versions.clear()
  useArchiveStore.setState({ boards: {} })
})
export function useArchiveState(boardId: string) {
  return useArchiveStore(state => state.boards[boardId] ?? initial)
}
