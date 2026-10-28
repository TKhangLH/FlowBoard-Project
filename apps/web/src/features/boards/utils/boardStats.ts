import type { Board } from '../types/board.types'

export function countCards(board: Board): number {
  return board.lists.reduce((total, list) => total + list.cards.length, 0)
}
