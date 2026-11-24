import { create } from 'zustand'
import { ApiError } from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { attachmentApi } from './attachmentApi'
import { attachmentSnapshotSchema, type AttachmentAdapter, type AttachmentSnapshot } from './attachment'
import { attachmentSessionRevision, subscribeAttachmentSession } from './attachmentSession'

export interface AttachmentState {
  data?: AttachmentSnapshot
  loading: boolean
  pending: boolean
  progress: number | null
  error: string
  forbidden: boolean
}
export const initialAttachmentState: AttachmentState = { loading: false, pending: false, progress: null, error: '', forbidden: false }
type Operation = (api: AttachmentAdapter, signal: AbortSignal, progress: (value: number) => void) => Promise<AttachmentSnapshot>
interface AttachmentStore {
  cards: Record<string, AttachmentState>
  load(boardId: string, cardId: string): Promise<boolean>
  mutate(boardId: string, cardId: string, operation: Operation): Promise<boolean>
  cancel(cardId: string): void
  deny(cardId: string): void
}
const controllers = new Map<string, AbortController>()
function applyCover(boardId: string, result: AttachmentSnapshot) {
  useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id === boardId ? {
    ...board, lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => card.id === result.cardId ? { ...card, cover: result.cover } : card) })),
  } : board) }))
}
export const useAttachmentStore = create<AttachmentStore>((set, get) => {
  const update = (id: string, patch: Partial<AttachmentState>) => set(state => ({ cards: { ...state.cards, [id]: { ...initialAttachmentState, ...state.cards[id], ...patch } } }))
  const run = async (boardId: string, cardId: string, operation: Operation, mutation: boolean): Promise<boolean> => {
    if (get().cards[cardId]?.pending || get().cards[cardId]?.loading) return false
    if (mutation) {
      const board = useBoardStore.getState().getBoardById(boardId)
      if (get().cards[cardId]?.forbidden || !board?.lists.some(list => list.cards.some(card => card.id === cardId)) || !canBoard(normalizeBoardRole(board?.role), 'card:update')) {
        update(cardId, { error: 'Bạn không có quyền thay đổi đính kèm.' }); return false
      }
    }
    controllers.get(cardId)?.abort()
    const controller = new AbortController()
    controllers.set(cardId, controller)
    const revision = attachmentSessionRevision()
    const current = () => controllers.get(cardId) === controller && !controller.signal.aborted && revision === attachmentSessionRevision()
    update(cardId, { loading: !mutation, pending: mutation, progress: null, error: '' })
    try {
      const response = await operation(attachmentApi(), controller.signal, value => { if (current()) update(cardId, { progress: value }) })
      if (!current()) return false
      const result = attachmentSnapshotSchema.parse(response)
      if (result.cardId !== cardId) throw new Error('Phản hồi không thuộc thẻ hiện tại.')
      applyCover(boardId, result)
      update(cardId, { data: result, loading: false, pending: false, forbidden: false })
      return true
    } catch (error) {
      if (!current()) return false
      const forbidden = error instanceof ApiError && error.status === 403
      update(cardId, { loading: false, pending: false, forbidden, ...(forbidden ? { data: undefined } : {}),
        error: forbidden ? 'Quyền truy cập đã thay đổi. Hãy mở lại bảng để kiểm tra quyền.'
          : error instanceof Error ? error.message : 'Không thể xử lý đính kèm. Vui lòng thử lại.' })
      return false
    } finally { if (controllers.get(cardId) === controller) controllers.delete(cardId) }
  }
  return {
    cards: {},
    deny: cardId => {
      controllers.get(cardId)?.abort(); controllers.delete(cardId)
      update(cardId, { data: undefined, pending: false, loading: false, forbidden: true, error: 'Quyền truy cập đã thay đổi. Hãy tải lại bảng để kiểm tra quyền.' })
    },
    load: (boardId, cardId) => run(boardId, cardId, (api, signal) => api.list(cardId, signal), false),
    mutate: (boardId, cardId, operation) => run(boardId, cardId, operation, true),
    cancel: cardId => {
      controllers.get(cardId)?.abort(); controllers.delete(cardId)
      update(cardId, { pending: false, loading: false, progress: null })
    },
  }
})
subscribeAttachmentSession(() => {
  controllers.forEach(controller => controller.abort()); controllers.clear()
  useAttachmentStore.setState({ cards: {} })
})
