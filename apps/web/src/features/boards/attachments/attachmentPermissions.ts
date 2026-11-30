import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'

export function canReadAttachments(boardId: string, cardId: string): boolean {
  const board = useBoardStore.getState().getBoardById(boardId)
  return !!board && canBoard(normalizeBoardRole(board.role), 'board:view')
    && board.lists.some(list => list.cards.some(card => card.id === cardId))
}

export function canEditAttachments(boardId: string, cardId: string): boolean {
  const board = useBoardStore.getState().getBoardById(boardId)
  const list = board?.lists.find(item => item.cards.some(card => card.id === cardId))
  const card = list?.cards.find(item => item.id === cardId)
  const archive = useArchiveStore.getState().boards[boardId]
  return !!board && !!list && !!card && !board.isArchived && !list.isArchived && !card.isArchived
    && !archive?.pending && !archive?.data?.cards.some(item => item.id === cardId)
    && !archive?.data?.lists.some(item => item.id === list.id)
    && canBoard(normalizeBoardRole(board.role), 'card:update')
}
