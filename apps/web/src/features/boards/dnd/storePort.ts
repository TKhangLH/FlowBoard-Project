import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { createMoveController } from './controller'
import type { BoardMovePort } from './controller'

const port: BoardMovePort = {
  read: id => useBoardStore.getState().getBoardById(id),
  update: (id, update) => useBoardStore.setState(state => ({
    boards: state.boards.map(board => board.id === id ? update(board) : board),
  })),
  session: () => useAuthStore.getState().user,
}

// No move API exists yet: update only FE membership/order in either data mode.
// Inject a verified CardMoveAdapter here once the backend contract is available.
export const boardMoveController = createMoveController(port)
