import { describe, expect, it } from 'vitest'
import { comparePositions, fractionalPositionSchema, positionForMove, sortBoardCards } from './position'
import { intentAt } from './model'
import type { Board } from '../types/board.types'
import { moveCardPayloadSchema } from './moveApi'

const target = '11111111-1111-4111-8111-111111111111'
function fixture(keys: string[]): Board {
  return { id: 'board', workspaceId: 'workspace', name: 'Synthetic', role: 'Member', lists: [
    { id: 'source', title: 'Source', cards: [{ id: 'moving', title: 'Moving', position: 'a9' }] },
    { id: target, title: 'Target', cards: keys.map((position, index) => ({ id: String(index), title: String(index), position })) },
  ] }
}

describe('PBI-013 fractional positions', () => {
  it.each([
    { keys: [], slot: 0, previous: null, next: null },
    { keys: ['a1', 'a2'], slot: 0, previous: null, next: 'a1' },
    { keys: ['a1', 'a2'], slot: 1, previous: 'a1', next: 'a2' },
    { keys: ['a1', 'a2'], slot: 2, previous: 'a2', next: null },
    { keys: ['a0'], slot: 0, previous: null, next: 'a0' },
    { keys: ['az'], slot: 1, previous: 'az', next: null },
  ])('allocates at slot $slot between $previous and $next', ({ keys, slot, previous, next }) => {
    const board = fixture(keys)
    const before = structuredClone(board)
    const position = positionForMove(board, intentAt(board, 'moving', target, slot)!)
    expect(fractionalPositionSchema.safeParse(position).success).toBe(true)
    if (previous) expect(previous < position).toBe(true)
    if (next) expect(position < next).toBe(true)
    expect(board).toEqual(before)
  })

  it('removes the dragged Card before selecting same-list neighbors', () => {
    const board = fixture(['a0', 'a1', 'a2'])
    const intent = intentAt(board, '2', target, 1)!
    const position = positionForMove(board, intent)
    expect(position > 'a0' && position < 'a1').toBe(true)
  })

  it('handles long keys without truncation, overflow or reindexing other Cards', () => {
    const prefix = 'a0' + '0'.repeat(10000)
    const board = fixture([prefix + '1', prefix + '2'])
    const before = structuredClone(board)
    const position = positionForMove(board, intentAt(board, 'moving', target, 1)!)
    expect(position.length).toBeGreaterThan(10000)
    expect(prefix + '1' < position && position < prefix + '2').toBe(true)
    expect(board).toEqual(before)
  })

  it('restores code-point Base62 ordering from an unordered API snapshot', () => {
    const keys = ['aa', 'aZ', 'az', 'a0', 'aA', 'a9', 'b00', 'Zz']
    const board = fixture(keys)
    expect(sortBoardCards(board).lists[1].cards.map(card => card.position)).toEqual([...keys].sort())
    expect(board.lists[1].cards.map(card => card.position)).toEqual(keys)
    expect(comparePositions('aZ', 'aa')).toBeLessThan(0)
    expect(comparePositions('a0', 'a0V')).toBeLessThan(0)
  })

  it.each(['', ' ', 'a', 'a!', 'b0', 'a00', null, 42])('rejects invalid payload position %j before transport', position => {
    expect(moveCardPayloadSchema.safeParse({ targetListId: target, position }).success).toBe(false)
  })
})
