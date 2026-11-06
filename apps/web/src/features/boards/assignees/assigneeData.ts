import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { assigneeApi, assigneeSessionRevision } from './assigneeApi'

export const canAssignMembers = (board: Board) => canBoard(normalizeBoardRole(board.role), 'card:update')
const pending = new Set<string>()

export async function toggleAssignee(boardId: string, cardId: string, userId: string, selected: boolean) {
  const key = JSON.stringify([boardId, cardId])
  if (pending.has(key)) throw new Error('Đang cập nhật thành viên. Vui lòng chờ.')
  const find = () => useBoardStore.getState().boards.find(board => board.id === boardId)
  const board = find()
  if (!board || !canAssignMembers(board)) throw new Error('Bạn không có quyền phân công thành viên.')
  const containsCard = () => find()?.lists.some(list => list.cards.some(card => card.id === cardId))
  if (!containsCard()) throw new Error('Không tìm thấy thẻ trong Board.')
  pending.add(key)
  const revision = assigneeSessionRevision()
  let stale = false
  const unsubscribe = useBoardStore.subscribe((state, previous) => {
    const latest = find()
    if (!latest || !canAssignMembers(latest) || !containsCard() || latest.workspaceId !== board.workspaceId
      || state.currentBoardId !== previous.currentBoardId) stale = true
  })
  try {
    const assignees = await assigneeApi.toggle(cardId, userId, selected)
    if (stale || revision !== assigneeSessionRevision()) throw new Error('Thẻ, quyền hoặc phiên đăng nhập đã thay đổi. Vui lòng mở lại thẻ.')
    useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id !== boardId ? item : {
      ...item, lists: item.lists.map(list => ({ ...list, cards: list.cards.map(card => card.id !== cardId ? card : { ...card, assignees }) })),
    }) }))
  } finally {
    unsubscribe()
    pending.delete(key)
  }
}
