import type { SearchItem, SearchResult } from '../searchSchema'
export const uuid = (n: number) => `04700000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const boardHit: SearchItem = { type: 'board', id: uuid(1), name: 'Thiết kế Board', boardId: uuid(1),
  boardName: 'Thiết kế Board', descriptionSnippet: null, listId: null, listName: null }
export const cardHit: SearchItem = { type: 'card', id: uuid(2), title: 'Thiết kế giao diện', boardId: uuid(1),
  boardName: 'Thiết kế Board', descriptionSnippet: '<img src=x onerror=alert(1)>', listId: uuid(3), listName: 'Cần làm' }
export const result = (items: SearchItem[] = [boardHit, cardHit], page = 1, total = items.length, limit = 20): SearchResult => ({
  items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
})
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
