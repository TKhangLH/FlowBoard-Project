import { describe, expect, it } from 'vitest'
import { intentAt, projectMove, reconcileBoard } from './model'
import type { Board } from '../types/board.types'

export const exampleBoard = (): Board => ({ id: 'board-a', name: 'Synthetic Board', workspaceId: 'workspace-a', role: 'Member',
  lists: [{ id: 'todo', title: 'Todo', cards: [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }, { id: 'c', title: 'Gamma' }] },
    { id: 'doing', title: 'Doing', cards: [{ id: 'd', title: 'Delta' }] }, { id: 'empty', title: 'Empty', cards: [] }] })

describe('move projection (pure functions, not browser DnD)', () => {
  it.each([
    ['c', 'todo', 0, ['c', 'a', 'b']], ['a', 'todo', 2, ['b', 'c', 'a']],
    ['b', 'todo', 0, ['b', 'a', 'c']], ['b', 'todo', 2, ['a', 'c', 'b']],
    ['a', 'doing', 0, ['a', 'd']], ['a', 'doing', 1, ['d', 'a']], ['a', 'empty', 0, ['a']],
  ])('moves %s into %s at %s', (card, list, index, expected) => {
    const board = exampleBoard()
    const before = structuredClone(board)
    const intent = intentAt(board, card, list, index)!
    const next = projectMove(board, intent)!
    expect(next.lists.find(item => item.id === list)?.cards.map(item => item.id)).toEqual(expected)
    expect(next.lists.flatMap(item => item.cards).map(item => item.id).sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(next.lists.flatMap(item => item.cards).find(item => item.id === card)).toBe(board.lists.flatMap(item => item.cards).find(item => item.id === card))
    expect(board).toEqual(before)
  })
  it('rejects missing resources, duplicate identity, invalid slots and stale neighbors', () => {
    const board = exampleBoard()
    expect(intentAt(board, 'missing', 'todo', 0)).toBeNull()
    expect(intentAt(board, 'a', 'missing', 0)).toBeNull()
    expect(intentAt(board, 'a', 'todo', -1)).toBeNull()
    expect(intentAt(board, 'a', 'todo', 3)).toBeNull()
    const intent = intentAt(board, 'a', 'doing', 0)!
    expect(projectMove(board, { ...intent, previousCardId: 'missing' })).toBeNull()
    expect(projectMove(board, { ...intent, boardId: 'other' })).toBeNull()
    board.lists[2].cards.push(board.lists[0].cards[0])
    expect(projectMove(board, intent)).toBeNull()
  })
  it('reconciles order without discarding edits/additions made during the request', () => {
    const baseline = exampleBoard()
    const snapshot = projectMove(baseline, intentAt(baseline, 'a', 'empty', 0)!)!
    const current = exampleBoard()
    current.lists[0].cards[0].title = 'Inline title'
    current.lists[0].title = 'Renamed List'
    current.lists[0].cards.push({ id: 'new', title: 'Added during move' })
    const result = reconcileBoard(snapshot, current, baseline)
    expect(result.lists[2].cards[0]).toEqual({ id: 'a', title: 'Inline title' })
    expect(result.lists[0].title).toBe('Renamed List')
    expect(result.lists[0].cards.at(-1)?.id).toBe('new')
  })
})
