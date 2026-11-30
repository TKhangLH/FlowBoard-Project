import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board, CardAssignee } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { assigneeApi, assigneeSessionRevision } from './assigneeApi'

export const canAssignMembers = (board: Board) => canBoard(normalizeBoardRole(board.role), 'card:update')
const pending = new Map<string, { isCurrent: () => boolean }>()

export class StaleAssigneeMutationError extends Error {
  constructor() { super('Thẻ, quyền hoặc phiên đăng nhập đã thay đổi. Vui lòng mở lại thẻ.') }
}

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

export async function toggleAssignee(boardId: string, cardId: string, userId: string, selected: boolean,
  optimistic?: { member: CardAssignee; signal: AbortSignal }) {
  const key = JSON.stringify([boardId, cardId])
  if (pending.get(key)?.isCurrent()) throw new Error('Đang cập nhật thành viên. Vui lòng chờ.')
  const find = () => useBoardStore.getState().boards.find(board => board.id === boardId)
  const findCard = (board: Board | undefined) => board?.lists
    .find(list => list.cards.some(card => card.id === cardId))?.cards.find(card => card.id === cardId)
  const board = find()
  if (!board || !canAssignMembers(board)) throw new Error('Bạn không có quyền phân công thành viên.')
  const card = findCard(board)
  if (!card) throw new Error('Không tìm thấy thẻ trong Board.')
  const revision = assigneeSessionRevision()
  const previous = card.assignees
  const currentBoardId = useBoardStore.getState().currentBoardId
  const expected = optimistic ? selected
    ? [...(previous ?? []).filter(member => member.id !== userId), optimistic.member]
    : (previous ?? []).filter(member => member.id !== userId) : previous
  let stale = false
  const ownsCurrentState = (latest: Board | undefined) => {
    const currentCard = findCard(latest)
    return !!latest && latest.role === board.role && latest.workspaceId === board.workspaceId
      && !!currentCard && currentCard.assignees === expected
  }
  const operation = { isCurrent: (): boolean => {
    return !stale && !optimistic?.signal.aborted && revision === assigneeSessionRevision()
      && pending.get(key) === operation && ownsCurrentState(find())
      && useBoardStore.getState().currentBoardId === currentBoardId
  } }
  if (optimistic?.signal.aborted) throw new StaleAssigneeMutationError()
  pending.set(key, operation)
  const patch = (assignees: CardAssignee[] | undefined) => {
    useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id !== boardId ? item : {
      ...item, lists: item.lists.map(list => list.cards.some(card => card.id === cardId)
        ? { ...list, cards: list.cards.map(card => card.id === cardId ? { ...card, assignees } : card) }
        : list),
    }) }))
  }
  if (optimistic) patch(expected)
  const unsubscribe = useBoardStore.subscribe((state, previous) => {
    // Array identity is ownership: a refetch/realtime/new operation replaces it,
    // even when the values happen to match. Changes to other Card fields are safe.
    if (state.currentBoardId !== previous.currentBoardId || !ownsCurrentState(find())) stale = true
  })
  try {
    const assignees = await assigneeApi.toggle(cardId, userId, selected)
    if (!operation.isCurrent()) throw new StaleAssigneeMutationError()
    unsubscribe()
    patch(assignees)
  } catch (error) {
    if (!operation.isCurrent()) throw new StaleAssigneeMutationError()
    unsubscribe()
    if (optimistic) patch(previous)
    throw error
  } finally {
    unsubscribe()
    if (pending.get(key) === operation) pending.delete(key)
  }
}
