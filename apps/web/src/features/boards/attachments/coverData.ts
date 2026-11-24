import { useBoardStore } from '../stores/useBoardStore'
import { readActiveBoard } from '../archive/archiveApi'
import { isMockMode } from '../../../dataMode'
import { getTableSessionRevision, subscribeTableSession } from '../table/tableApi'

const refreshes = new Map<string, { time: number; promise: Promise<void> }>()
subscribeTableSession(() => refreshes.clear())
/** Deduplicate signed URL refreshes at Board scope, never GET cover per card. */
export function refreshBoardCovers(boardId: string): Promise<void> {
  if (isMockMode()) return Promise.resolve()
  // readActiveBoard owns the Table API refresh scope. A refresh of its access
  // token must not be mistaken for logout by another feature's token tracker.
  const session = getTableSessionRevision()
  const previous = refreshes.get(boardId)
  if (previous && Date.now() - previous.time < 30_000) return previous.promise
  const before = new Map(useBoardStore.getState().getBoardById(boardId)?.lists.flatMap(list => list.cards.map(card => [card.id, card.cover] as const)))
  const promise = readActiveBoard(boardId).then(lists => {
    if (session !== getTableSessionRevision()) return
    const covers = new Map(lists.flatMap(list => list.cards.map(card => [card.id, card.cover] as const)))
    useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id === boardId ? {
      ...board, lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => covers.has(card.id) && card.cover === before.get(card.id) ? { ...card, cover: covers.get(card.id) } : card) })),
    } : board) }))
  })
  refreshes.set(boardId, { time: Date.now(), promise })
  return promise
}
