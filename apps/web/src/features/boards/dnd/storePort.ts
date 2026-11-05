import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { createMoveController } from './controller'
import type { BoardMovePort } from './controller'
import { cardMoveWriter } from './moveApi'

const port: BoardMovePort = {
  read: id => useBoardStore.getState().getBoardById(id),
  update: (id, update) => useBoardStore.setState(state => ({
    boards: state.boards.map(board => board.id === id ? update(board) : board),
  })),
  session: () => useAuthStore.getState().user,
}

export const boardMoveController = createMoveController(port, undefined, cardMoveWriter)
