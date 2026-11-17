import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { patchArchived, readActiveBoard } from './archiveApi'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const boardId = uuid(1)
const listId = uuid(2)
const cardId = uuid(3)
const timestamp = '2026-11-13T00:00:00.000Z'
const card = (id: string) => ({ id, listId, listTitle: 'Todo', title: `Card ${id}`,
  position: 'a0', dueDate: null, assignees: [], labels: [] })

beforeEach(() => useAuthStore.setState({ token: 'synthetic-archive-token', isAuthenticated: true }))
afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.setState({ token: null, isAuthenticated: false })
})

describe('PBI-035 archive API contract from origin/pr-124', () => {
  it.each([
    { kind: 'card', archived: true, id: cardId, path: `/api/cards/${cardId}/archive`, body: { isArchived: true } },
    { kind: 'card', archived: false, id: cardId, path: `/api/cards/${cardId}/restore`, body: { isArchived: false } },
    { kind: 'list', archived: true, id: listId, path: `/api/boards/${boardId}/lists/${listId}/archive`, body: { isArchived: true } },
    { kind: 'list', archived: false, id: listId, path: `/api/boards/${boardId}/lists/${listId}/restore`, body: {} },
  ] as const)('PATCH $kind archived=$archived uses its exact route and body', async scenario => {
    const data = { id: scenario.id, boardId, listId, title: 'Synthetic item', position: scenario.kind === 'card' ? 'a0' : 0,
      dueDate: null, isArchived: scenario.archived, createdAt: timestamp, updatedAt: timestamp }
    const fetcher = vi.fn().mockResolvedValue(Response.json({ data }))
    vi.stubGlobal('fetch', fetcher)

    await patchArchived(boardId, scenario.kind, scenario.id, scenario.archived)

    expect(fetcher).toHaveBeenCalledTimes(1)
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(scenario.path)
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body)).toEqual(scenario.body)
    expect(init.headers.get('Content-Type')).toBe('application/json')
    expect(init.headers.get('Authorization')).toBe('Bearer synthetic-archive-token')
  })

  it('reads every active page using the BE nextOffset and retains empty Lists in server order', async () => {
    const emptyList = { id: uuid(4), title: 'Empty', position: 0 }
    const todo = { id: listId, title: 'Todo', position: 1 }
    const first = card(cardId)
    const second = { ...card(uuid(5)), title: 'Second from BE', position: 'a1' }
    const fetcher = vi.fn().mockImplementation(async (path: string) => {
      const params = new URL(path, 'http://localhost').searchParams
      if (params.get('offset') === '0') return Response.json({ data: { cards: [first], lists: [emptyList, todo], nextOffset: 37 } })
      if (params.get('offset') === '37') return Response.json({ data: { cards: [second], lists: [emptyList, todo], nextOffset: null } })
      throw new Error(`Unexpected test request: ${path}`)
    })
    vi.stubGlobal('fetch', fetcher)

    const lists = await readActiveBoard(boardId)

    expect(lists.map(list => list.id)).toEqual([emptyList.id, listId])
    expect(lists[0].cards).toEqual([])
    expect(lists[1].cards.map(item => [item.id, item.title, item.position])).toEqual([
      [first.id, first.title, first.position], [second.id, second.title, second.position],
    ])
    expect(fetcher).toHaveBeenCalledTimes(2)
    for (const [path, init] of fetcher.mock.calls) {
      const url = new URL(path, 'http://localhost')
      expect(url.pathname).toBe(`/api/boards/${boardId}/cards`)
      expect(url.searchParams.get('archived')).toBe('false')
      expect(url.searchParams.get('groupBy')).toBe('list')
      expect(init.method).toBe('GET')
    }
  })
})
