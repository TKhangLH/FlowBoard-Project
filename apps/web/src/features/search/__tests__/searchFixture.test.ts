import { describe, expect, it } from 'vitest'
import { searchFixture, searchMockId } from '../mock/searchFixture'
import { searchResponseSchema } from '../searchSchema'
import type { Board } from '../../boards/types/board.types'
import { uuid } from './fixtures'

const boards: Board[] = [{ id: 'board-synthetic', name: 'Thiết kế Board', workspaceId: 'workspace-synthetic',
  description: 'chỉ mô tả Board', lists: [
    { id: 'todo', title: 'Cần làm', cards: [{ id: 'a', title: 'Thiết kế đăng nhập', description: 'Mô tả riêng 😀' },
      { id: 'b', title: 'API', description: 'thiết kế giao diện' }, { id: 'archived', title: 'Thiết kế bí mật', isArchived: true }] },
    { id: 'old', title: 'Archived list', isArchived: true, cards: [{ id: 'c', title: 'Thiết kế cũ' }] },
  ] }, { id: 'archived-board', name: 'Thiết kế cũ', workspaceId: 'workspace-synthetic', isArchived: true, lists: [] }]
const input = { q: 'thiet ke', type: 'all' as const, page: 1, limit: 2 }
describe('synthetic search server contract', () => {
  it('uses accent-insensitive substring search, returns both groups with shared pagination and excludes archived items', () => {
    const first = searchFixture(boards, input), second = searchFixture(boards, { ...input, page: 2 })
    expect(first.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 })
    expect(first.items.map(item => item.type)).toEqual(['board', 'card'])
    expect(second.items).toHaveLength(1)
    expect(searchResponseSchema.safeParse({ data: first }).success).toBe(true)
    expect(searchResponseSchema.safeParse({ data: second }).success).toBe(true)
    expect(searchFixture(boards, { ...input, page: 3 }).items).toEqual([])
  })
  it('does not add related Boards or match Board descriptions or List names', () => {
    expect(searchFixture(boards, { ...input, q: 'giao dien' }).items.map(item => item.type)).toEqual(['card'])
    expect(searchFixture(boards, { ...input, q: 'chỉ mô tả Board' }).items).toEqual([])
    expect(searchFixture(boards, { ...input, q: 'Cần làm' }).items).toEqual([])
  })
  it('supports type/Board filters, empty pages and stable mock UUID aliases', () => {
    expect(searchFixture(boards, { ...input, type: 'board' }).items).toHaveLength(1)
    expect(searchFixture(boards, { ...input, type: 'card' }).pagination.total).toBe(2)
    expect(searchFixture(boards, { ...input, boardId: uuid(999) }).pagination.totalPages).toBe(0)
    expect(searchMockId(boards[0].id)).toBe(searchMockId(boards[0].id))
    expect(searchMockId(uuid(1))).toBe(uuid(1))
    expect(searchFixture(boards, { ...input, boardId: searchMockId(boards[0].id) }).pagination.total).toBe(3)
  })
})
