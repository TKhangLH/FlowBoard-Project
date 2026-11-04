import { useBoardStore } from '../stores/useBoardStore'
import { canEditDueDate, DUE_DATE_ERROR, parseDueDate } from './dueDate'

type Result = { success: true } | { success: false; error: string }

/** FE-only boundary until a Due Date API contract exists. Always patch the latest Card by ID. */
function update(boardId: string, cardId: string, dueDate: string | null): Result {
  let result: Result = { success: false, error: 'Không tìm thấy thẻ trong Board này.' }
  useBoardStore.setState(state => {
    const board = state.boards.find(item => item.id === boardId)
    if (!board || !canEditDueDate(board)) {
      result = { success: false, error: 'Bạn không có quyền thay đổi hạn chót.' }
      return state
    }
    const card = board.lists.flatMap(list => list.cards).find(item => item.id === cardId)
    if (!card) return state
    result = { success: true }
    if ((card.dueDate ?? null) === dueDate) return state
    return { boards: state.boards.map(item => item.id === boardId ? { ...item,
      lists: item.lists.map(list => ({ ...list, cards: list.cards.map(current => current.id === cardId
        ? { ...current, dueDate, dueDateUnsaved: true } : current) })),
    } : item) }
  })
  return result
}

export const dueDateData = {
  save(boardId: string, cardId: string, input: unknown): Result {
    const dueDate = parseDueDate(input)
    return dueDate === null ? { success: false, error: DUE_DATE_ERROR } : update(boardId, cardId, dueDate)
  },
  remove: (boardId: string, cardId: string) => update(boardId, cardId, null),
}
