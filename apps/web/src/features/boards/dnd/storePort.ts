import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { createMoveController } from './controller'
import type { BoardMovePort } from './controller'
import { createHttpCardMoveAdapter } from './httpAdapter'

const port: BoardMovePort = {
  read: id => useBoardStore.getState().getBoardById(id),
  update: (id, update) => useBoardStore.setState(state => ({
    boards: state.boards.map(board => board.id === id ? update(board) : board),
  })),
  session: () => useAuthStore.getState().user,
}

export const httpCardMoveAdapter = createHttpCardMoveAdapter({
  readBoard: id => port.read(id),
  onCardMoved: (boardId, movedCard) => {
    port.update(boardId, board => ({
      ...board,
      lists: board.lists.map(list => ({
        ...list,
        cards: list.cards.map(card =>
          card.id === movedCard.id ? { ...card, position: movedCard.position } : card,
        ),
      })),
    }))
  },
})

export const boardMoveController = createMoveController(port, httpCardMoveAdapter)
