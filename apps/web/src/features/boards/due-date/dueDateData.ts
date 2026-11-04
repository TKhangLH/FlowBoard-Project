import { ApiError } from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { canEditDueDate, DUE_DATE_ERROR, parseDueDate } from './dueDate'
import { dueDateApi } from './dueDateApi'
import { dueDateSessionRevision } from './dueDateSession'
import { isMockMode } from '../../../dataMode'
import { mockDueDateId } from '../../../mock/dueDateIds'

type Result = { success: true } | { success: false; error: string; code?: string }
const pending = new Set<string>()

async function update(boardId: string, cardId: string, dueDate: string | null): Promise<Result> {
  const key = JSON.stringify([boardId, cardId])
  if (pending.has(key)) return { success: false, error: 'Đang lưu hạn chót.', code: 'PENDING' }
  const find = () => useBoardStore.getState().boards.find(item => item.id === boardId)
  const board = find()
  if (!board || !canEditDueDate(board)) return { success: false, error: 'Bạn không có quyền thay đổi hạn chót.', code: 'FORBIDDEN' }
  const containsCard = () => find()?.lists.some(list => list.cards.some(card => card.id === cardId))
  if (!containsCard()) return { success: false, error: 'Không tìm thấy thẻ trong Board này.', code: 'CARD_NOT_FOUND' }

  pending.add(key)
  const revision = dueDateSessionRevision()
  let stale = false
  // Latch invalidation even when navigating away and back. DnD is allowed.
  const unsubscribe = useBoardStore.subscribe((state, previous) => {
    const current = find()
    if (state.currentBoardId !== previous.currentBoardId || !containsCard()
      || !current || current.workspaceId !== board.workspaceId || !canEditDueDate(current)) stale = true
  })
  try {
    const dto = await dueDateApi.update(cardId, dueDate)
    if (stale || revision !== dueDateSessionRevision()) {
      return { success: false, error: 'Thẻ, Board hoặc phiên đăng nhập đã thay đổi. Vui lòng thử lại.', code: 'STALE_RESPONSE' }
    }
    if (!find()?.lists.some(list => (isMockMode() ? mockDueDateId(list.id) : list.id) === dto.listId)) {
      return { success: false, error: 'Phản hồi hạn chót không thuộc Board này.', code: 'INVALID_RESPONSE' }
    }
    // Patch only this field on the latest Card. A response-time title, position,
    // listId or isOverdue must not undo labels, an inline edit or a newer DnD.
    useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id === boardId ? {
      ...item, lists: item.lists.map(list => ({ ...list, cards: list.cards.map(card => card.id === cardId
        ? { ...card, dueDate: dto.dueDate, dueDateUnsaved: false } : card) })),
    } : item) }))
    return { success: true }
  } catch (error) {
    return { success: false,
      error: error instanceof ApiError ? error.message : 'Không thể lưu hạn chót. Vui lòng thử lại.',
      code: error instanceof ApiError ? error.code : undefined }
  } finally {
    unsubscribe()
    pending.delete(key)
  }
}

export const dueDateData = {
  async save(boardId: string, cardId: string, input: unknown): Promise<Result> {
    const dueDate = parseDueDate(input)
    return dueDate === null ? { success: false, error: DUE_DATE_ERROR } : update(boardId, cardId, dueDate)
  },
  remove: (boardId: string, cardId: string) => update(boardId, cardId, null),
}
