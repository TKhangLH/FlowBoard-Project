import { useBoardStore } from '../stores/useBoardStore'
import { readActiveBoard } from '../archive/archiveApi'
import { isMockMode } from '../../../dataMode'
import { apiRequest } from '../../../api'
import { attachmentAuthOptions, attachmentSessionRevision } from './attachmentSession'
import { coverReadRevision, preserveNewerCovers } from './attachmentCoverState'

/** Refresh metadata once per mutation, never list attachments per visible Card.
 * Image URL renewal is independent and uses the URL endpoint/cache. */
export async function refreshBoardCovers(boardId: string, signal?: AbortSignal): Promise<void> {
  if (isMockMode()) return
  const session = attachmentSessionRevision()
  const revision = coverReadRevision()
  const lists = await readActiveBoard(boardId, (path, init) => apiRequest(path, { ...init, signal }, attachmentAuthOptions()))
  if (signal?.aborted || session !== attachmentSessionRevision()) throw new DOMException('Cover refresh cancelled', 'AbortError')
  const safe = preserveNewerCovers(lists, revision)
  const covers = new Map(safe.flatMap(list => list.cards.map(card => [card.id, card.coverAttachment] as const)))
  useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id === boardId ? {
    ...board, lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => covers.has(card.id) ? { ...card, coverAttachment: covers.get(card.id) } : card) })),
  } : board) }))
}
