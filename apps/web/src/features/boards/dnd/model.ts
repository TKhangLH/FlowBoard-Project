import type { Board, BoardList } from '../types/board.types'

/** Internal intent only. This is deliberately not an HTTP payload. */
export interface MoveCardIntent {
  boardId: string
  cardId: string
  sourceListId: string
  targetListId: string
  previousCardId: string | null
  nextCardId: string | null
}

export interface CardMoveAdapter {
  move(intent: MoveCardIntent, signal: AbortSignal): Promise<void>
  /** Must return ordered cards AND the current actor's Board role. */
  loadBoard(boardId: string, signal: AbortSignal): Promise<Board>
}

/** Production contract exposes a move response, but no full Board read. */
export interface CardMoveWriter {
  enabled(): boolean
  prepare?(intent: MoveCardIntent, before: Board): string
  move(intent: MoveCardIntent, before: Board, signal: AbortSignal): Promise<{ position: string }>
}

export function orderSignature(board: Board): string {
  return JSON.stringify(board.lists.map(list => [list.id, list.cards.map(card => card.id)]))
}

export function intentAt(board: Board, cardId: string, targetListId: string, slot: number): MoveCardIntent | null {
  const source = board.lists.find(list => list.cards.some(card => card.id === cardId))
  const target = board.lists.find(list => list.id === targetListId)
  if (!source || !target || !Number.isInteger(slot)) return null
  const cards = target.cards.filter(card => card.id !== cardId)
  if (slot < 0 || slot > cards.length) return null
  return { boardId: board.id, cardId, sourceListId: source.id, targetListId,
    previousCardId: cards[slot - 1]?.id ?? null, nextCardId: cards[slot]?.id ?? null }
}

/** Never generates keys, copies a Card, or changes its identity. Invalid neighbors fail closed. */
export function projectMove(board: Board, intent: MoveCardIntent): Board | null {
  if (board.id !== intent.boardId) return null
  const matches = board.lists.flatMap(list => list.cards.filter(card => card.id === intent.cardId))
  if (matches.length !== 1) return null
  const source = board.lists.find(list => list.id === intent.sourceListId)
  const target = board.lists.find(list => list.id === intent.targetListId)
  if (!source?.cards.some(card => card.id === intent.cardId) || !target) return null
  const remaining = target.cards.filter(card => card.id !== intent.cardId)
  const slot = intent.nextCardId === null ? remaining.length : remaining.findIndex(card => card.id === intent.nextCardId)
  if (slot < 0 || (remaining[slot - 1]?.id ?? null) !== intent.previousCardId) return null
  const cards = [...remaining.slice(0, slot), matches[0], ...remaining.slice(slot)]
  return { ...board, lists: board.lists.map(list => list.id === target.id ? { ...list, cards }
    : list.id === source.id ? { ...list, cards: list.cards.filter(card => card.id !== intent.cardId) } : list) }
}

/** Preserve edits and creations made while a move/read was in flight, not a whole stale Board. */
export function reconcileBoard(snapshot: Board, current: Board, baseline: Board): Board {
  const oldCards = new Map(baseline.lists.flatMap(list => list.cards.map(card => [card.id, card] as const)))
  const currentCards = new Map(current.lists.flatMap(list => list.cards.map(card => [card.id, card] as const)))
  const snapshotIds = new Set(snapshot.lists.flatMap(list => list.cards.map(card => card.id)))
  const lists: BoardList[] = snapshot.lists.map(list => {
    const local = current.lists.find(item => item.id === list.id)
    const old = baseline.lists.find(item => item.id === list.id)
    return { ...list, title: local && old && local.title !== old.title ? local.title : list.title,
      cards: [
        ...list.cards.map(card => {
          const latest = currentCards.get(card.id)
          const before = oldCards.get(card.id)
          return latest && before && latest.title !== before.title ? { ...card, title: latest.title } : card
        }),
        ...(local?.cards.filter(card => !oldCards.has(card.id) && !snapshotIds.has(card.id)) ?? []),
      ] }
  })
  return { ...current, role: snapshot.role, lists }
}
