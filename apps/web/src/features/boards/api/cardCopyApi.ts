import { z } from 'zod'
import { ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { readActiveBoard } from '../archive/archiveApi'
import { tableRequest } from '../table/tableApi'
import { useBoardStore } from '../stores/useBoardStore'
import { sortBoardCards } from '../dnd/position'
import type { Board } from '../types/board.types'

type CopyDestination = { id: string; name: string; role?: string | null }
export interface CopyCardInput { boardId: string; listId: string; title: string; index: number; keepComments: boolean }

export const canCopyTo = (board: CopyDestination) => canBoard(normalizeBoardRole(board.role), 'card:create')

export async function readCopyBoards(signal: AbortSignal): Promise<CopyDestination[]> {
  if (isMockMode()) return useBoardStore.getState().boards.filter(board => !board.isArchived && canCopyTo(board))
  const { data } = await tableRequest('/api/workspaces', { signal }) as { data: {
    memberWorkspaces: { id: string }[]; guestWorkspaces?: { boards: CopyDestination[] }[]
  } }
  const workspaces = await Promise.all(data.memberWorkspaces.map(async workspace => {
    const response = await tableRequest(`/api/workspaces/${encodeURIComponent(workspace.id)}/boards`, { signal }) as { data: CopyDestination[] }
    return response.data
  }))
  const boards = new Map((data.guestWorkspaces ?? []).flatMap(workspace => workspace.boards).map(board => [board.id, board]))
  for (const board of workspaces.flat()) boards.set(board.id, board)
  return [...boards.values()].filter(canCopyTo)
}

export async function readCopyLists(boardId: string, signal: AbortSignal) {
  if (isMockMode()) return useBoardStore.getState().getBoardById(boardId)?.lists ?? []
  return readActiveBoard(boardId, (path, options) => tableRequest(path, { ...options, signal }))
}

const copyResponse = z.object({ data: z.object({
  id: z.string().min(1), listId: z.string(), title: z.string(), description: z.string().nullish(),
  dueDate: z.string().nullable(), position: z.string().optional(), labelIds: z.array(z.string()),
}) })

export async function copyCard(sourceId: string, input: CopyCardInput) {
  const response = await tableRequest(`/api/cards/${encodeURIComponent(sourceId)}/copy`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
  const parsed = copyResponse.safeParse(response)
  if (!parsed.success || parsed.data.data.listId !== input.listId) throw new ApiError('Phản hồi sao chép thẻ không hợp lệ.', 502)
  const card = parsed.data.data
  useBoardStore.setState(state => ({ boards: state.boards.map(board => {
    if (board.id !== input.boardId || !board.lists.some(list => list.id === input.listId)) return board
    const updated: Board = { ...board, lists: board.lists.map(list => {
      if (list.id !== input.listId || list.cards.some(item => item.id === card.id)) return list
      const cards = [...list.cards]
      cards.splice(input.index, 0, card)
      return { ...list, cards }
    }) }
    return isMockMode() ? updated : sortBoardCards(updated)
  }) }))
  return card
}
