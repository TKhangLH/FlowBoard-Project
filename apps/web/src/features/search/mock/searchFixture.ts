import type { Board } from '../../boards/types/board.types'
import { searchInputSchema, type SearchInput, type SearchItem, type SearchResult } from '../searchSchema'

// Stable mock-only aliases survive reload/Back/Forward without changing legacy
// fixtures or relaxing production UUID validation. Never persist search results.
export function searchMockId(id: string): string {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return id
  const hex = [0, 1, 2, 3].map(seed => {
    let hash = 2166136261 ^ seed
    for (const char of `search:${id}`) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)
    return (hash >>> 0).toString(16).padStart(8, '0')
  }).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`
}
export const mockSearchNormalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase()
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

/** Synthetic server boundary only. Production authorization belongs to BE. */
export function searchFixture(boards: Board[], raw: SearchInput): SearchResult {
  const input = searchInputSchema.parse(raw)
  const q = mockSearchNormalize(input.q)
  const items: SearchItem[] = []
  for (const board of boards) {
    if (board.isArchived || (input.boardId && input.boardId !== searchMockId(board.id))) continue
    const context = { boardId: searchMockId(board.id), boardName: board.name }
    if (input.type !== 'card' && mockSearchNormalize(board.name).includes(q)) {
      items.push({ ...context, type: 'board', id: context.boardId, name: board.name,
        descriptionSnippet: null, listId: null, listName: null })
    }
    if (input.type === 'board') continue
    for (const list of board.lists) {
      if (list.isArchived) continue
      for (const card of list.cards) {
        if (card.isArchived || ![card.title, card.description ?? ''].some(text => mockSearchNormalize(text).includes(q))) continue
        items.push({ ...context, type: 'card', id: searchMockId(card.id), title: card.title,
          descriptionSnippet: card.description == null ? null : [...card.description].slice(0, 200).join(''),
          listId: searchMockId(list.id), listName: list.title })
      }
    }
  }
  items.sort((a, b) => compare(a.type, b.type)
    || compare(mockSearchNormalize(a.type === 'board' ? a.name : a.title), mockSearchNormalize(b.type === 'board' ? b.name : b.title))
    || compare(a.id, b.id))
  return { items: items.slice((input.page - 1) * input.limit, input.page * input.limit),
    pagination: { page: input.page, limit: input.limit, total: items.length, totalPages: Math.ceil(items.length / input.limit) } }
}
