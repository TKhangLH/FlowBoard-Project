import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getTableCards, tableResponseSchema } from './tableApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { mockApiRequest } from '../../../mock/mockApi'
import { useBoardStore } from '../stores/useBoardStore'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
const id = '00000000-0000-4000-8000-000000000001'
const valid = { id, title: 'Synthetic card', listId: id, listTitle: 'Todo', position: 'a0',
  dueDate: null, assignees: [{ userId: id, fullName: 'Synthetic Person' }], labels: [{ id, name: 'Bug', color: 'red' }] }
const payload = { data: { cards: [valid], nextOffset: 87 } }
function expectCardRequest(path: string, boardId: string, query: Record<string, string>) {
  const url = new URL(path, 'http://localhost')
  expect(url.pathname).toBe(`/api/boards/${encodeURIComponent(boardId)}/cards`)
  expect(Object.fromEntries(url.searchParams)).toEqual({ limit: '50', archived: 'false', ...query })
}
beforeEach(() => { useAuthStore.setState({ token: 'synthetic-token', isAuthenticated: true }) })
afterEach(() => { vi.unstubAllGlobals(); useAuthStore.setState({ token: null, isAuthenticated: false }) })

describe('Table API transport and contract (synthetic responses)', () => {
  it('uses the existing client with Bearer, active-only pagination, and accepts the envelope', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(payload))
    vi.stubGlobal('fetch', fetcher)
    expect(await getTableCards('board/id', 13)).toEqual(payload.data)
    const [path, options] = fetcher.mock.calls[0]
    expectCardRequest(path, 'board/id', { offset: '13' })
    expect(options.method).toBe('GET')
    expect(options.headers.get('Authorization')).toBe('Bearer synthetic-token')
    expect(options.credentials).toBe('include')
  })

  it('refreshes an expired token through the existing API client', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ data: { accessToken: 'synthetic-refreshed' } }))
      .mockResolvedValueOnce(Response.json(payload))
    vi.stubGlobal('fetch', fetcher)
    expect(await getTableCards(id, 0)).toEqual(payload.data)
    expect(fetcher.mock.calls[1][0]).toBe('/api/auth/refresh')
    expect(fetcher.mock.calls[2][1].headers.get('Authorization')).toBe('Bearer synthetic-refreshed')
    expect(useAuthStore.getState().token).toBe('synthetic-refreshed')
  })

  it('sends filters together, preserves groupBy=list and encodes the single sort for subsequent pages', async () => {
    const fetcher = vi.fn().mockImplementation(async () => Response.json(payload))
    vi.stubGlobal('fetch', fetcher)
    const query = { listId: id, assigneeId: 'unassigned', labelId: 'unlabeled', dueDateFilter: 'overdue',
      sortBy: 'dueDate', sortDirection: 'desc', groupBy: 'list' } as const
    await getTableCards(id, 0, query)
    await getTableCards(id, 87, query)
    const params = new URL(fetcher.mock.calls[1][0], 'http://localhost').searchParams
    expectCardRequest(fetcher.mock.calls[1][0], id, { offset: '87', ...query })
    expect(params.getAll('sortBy')).toEqual(['dueDate'])
  })

  it('omits sortDirection without sortBy for default Kanban order', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(payload))
    vi.stubGlobal('fetch', fetcher)
    await getTableCards(id, 0, { sortDirection: 'desc', groupBy: 'list' })
    expectCardRequest(fetcher.mock.calls[0][0], id, { offset: '0', groupBy: 'list' })
  })

  it.each([
    { cards: [], nextOffset: null },
    { data: { cards: [] } },
    { data: { cards: [], nextOffset: -1 } },
    { data: { cards: [], nextOffset: 1.5 } },
    { data: { cards: [{ ...valid, dueDate: 'tomorrow' }], nextOffset: null } },
    { data: { cards: [{ ...valid, assignees: [{ id, name: 'Wrong shape' }] }], nextOffset: null } },
    { data: { cards: [{ ...valid, labels: [{ id, name: 'Bug' }] }], nextOffset: null } },
    { data: { cards: [{ ...valid, listTitle: undefined }], nextOffset: null } },
  ])('rejects malformed server responses %#', async response => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(response)))
    await expect(getTableCards(id, 0)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it.each([400, 403, 500])('propagates HTTP %s without local fallback', async status => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: { message: 'Synthetic failure' } }, { status })))
    await expect(getTableCards(id, 0)).rejects.toMatchObject({ status })
  })

  it('the FE mock endpoint matches the Zod contract and paginates at the server boundary', async () => {
    const previous = useBoardStore.getState().boards
    try {
      useBoardStore.setState({ boards: [{ id: 'mock-board', name: 'Synthetic Board', workspaceId: 'ws',
        labels: [{ id: 'mock-label', name: 'Bug', color: 'red' }],
        lists: [{ id: 'mock-list', title: 'Todo', cards: Array.from({ length: 51 }, (_, n) => ({
          id: `mock-card-${n}`, title: `Card ${n}`, labelIds: ['mock-label'],
        })) }] }] })
      const first = tableResponseSchema.parse(await (await mockApiRequest('/api/boards/mock-board/cards?limit=50&offset=0', {})).json()).data
      expect(first.cards).toHaveLength(50)
      expect(first.cards[0].labels[0].name).toBe('Bug')
      expect(first.nextOffset).toBe(50)
      const last = tableResponseSchema.parse(await (await mockApiRequest(`/api/boards/mock-board/cards?limit=50&offset=${first.nextOffset}`, {})).json()).data
      expect(last.cards.map(card => card.title)).toEqual(['Card 50'])
      expect(last.nextOffset).toBeNull()
    } finally { useBoardStore.setState({ boards: previous }) }
  })
})
