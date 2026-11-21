import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { assigneeApi, assigneeSessionRevision } from './assigneeApi'

export const canAssignMembers = (board: Board) => canBoard(normalizeBoardRole(board.role), 'card:update')
const pending = new Set<string>()

export function syncBoardAssigneeAvatarUrls(boardId: string, members: { id: string; avatarUrl?: string | null }[]) {
  const avatarUrls = new Map(members.map(member => [member.id, member.avatarUrl]))
  useBoardStore.setState(state => {
    let boardChanged = false
    const boards = state.boards.map(board => {
      if (board.id !== boardId) return board
      let currentBoardChanged = false
      const lists = board.lists.map(list => {
        let listChanged = false
        const cards = list.cards.map(card => {
          if (!card.assignees?.length) return card
          let cardChanged = false
          const assignees = card.assignees.map(assignee => {
            if (!avatarUrls.has(assignee.id)) return assignee
            const avatarUrl = avatarUrls.get(assignee.id)
            if (avatarUrl === undefined) return assignee
            if (assignee.avatarUrl === avatarUrl) return assignee
            cardChanged = true
            return { ...assignee, avatarUrl }
          })
          if (!cardChanged) return card
          listChanged = true
          return { ...card, assignees }
        })
        if (!listChanged) return list
        currentBoardChanged = true
        return { ...list, cards }
      })
      if (!currentBoardChanged) return board
      boardChanged = true
      return { ...board, lists }
    })
    return boardChanged ? { boards } : state
  })
}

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
