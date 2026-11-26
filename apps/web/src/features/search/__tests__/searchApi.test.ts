// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { searchApi } from '../searchApi'
import { searchInputSchema, searchQuerySchema, searchResponseSchema } from '../searchSchema'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { tableRequest } from '../../boards/table/tableApi'
import { deferred, result, uuid } from './fixtures'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const input = { q: 'thiet ke', type: 'all' as const, page: 1, limit: 20 }
beforeEach(() => useAuthStore.setState({ user: { id: uuid(10), name: 'Synthetic', email: 'synthetic@example.test' }, token: 'synthetic', isAuthenticated: true }))
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('search contract and real HTTP adapter', () => {
  it.each(['', '   ', ' a ', 'a'.repeat(101), '\0ab', ' '.repeat(1001)])('rejects invalid query %j', q => {
    expect(searchQuerySchema.safeParse(q).success).toBe(false)
  })
  it('trims, NFC normalizes and counts Unicode code points', () => {
    expect(searchQuerySchema.parse('  thiết kế  ')).toBe('thiết kế')
    expect(searchQuerySchema.safeParse('😀'.repeat(100)).success).toBe(true)
    expect(searchQuerySchema.safeParse('😀'.repeat(101)).success).toBe(false)
    expect(searchQuerySchema.safeParse('e\u0301')).toMatchObject({ success: false })
  })
  it.each([{ limit: 51 }, { page: 0 }, { page: 1.5 }, { boardId: 'board-mvp' }, { type: 'list' }, { page: 2147483647, limit: 50 }])('rejects invalid parameters %j', override => {
    expect(searchInputSchema.safeParse({ ...input, ...override }).success).toBe(false)
  })
  it('sends normalized query, optional Board scope, no-store, bearer and AbortSignal', async () => {
    const fetch = vi.fn().mockResolvedValue(json({ data: result() }))
    vi.stubGlobal('fetch', fetch)
    expect(await searchApi({ ...input, q: '  thiết kế ', boardId: uuid(1) }, new AbortController().signal)).toEqual(result())
    const [url, init] = fetch.mock.calls[0]
    const query = new URL(url, 'http://localhost').searchParams
    expect(query.get('q')).toBe('thiết kế')
    expect(Object.fromEntries(query)).toMatchObject({ type: 'all', boardId: uuid(1), page: '1', limit: '20' })
    expect(init.cache).toBe('no-store')
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer synthetic')
  })
  it('uses existing refresh and retains the session after a successful refresh', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ data: { accessToken: 'synthetic-refreshed' } }))
      .mockResolvedValueOnce(json({ data: result() }))
    vi.stubGlobal('fetch', fetch)
    await expect(searchApi(input, new AbortController().signal)).resolves.toEqual(result())
    expect(fetch.mock.calls[1][0]).toBe('/api/auth/refresh')
    expect(new Headers(fetch.mock.calls[2][1].headers).get('Authorization')).toBe('Bearer synthetic-refreshed')
    expect(useAuthStore.getState().token).toBe('synthetic-refreshed')
  })
  it.each(['concurrent', 'late'])('shares refresh with a %s Table request using the same expired token', async timing => {
    const refresh = deferred<Response>()
    const expiredTable = deferred<Response>()
    const tableData = { data: { cards: [], nextOffset: null } }
    const tablePath = '/api/boards/fixture/cards'
    const fetch = vi.fn((path: string, init?: RequestInit) => {
      if (path === '/api/auth/refresh') return refresh.promise.then(response => response.clone())
      const isTable = path === tablePath
      const authorization = new Headers(init?.headers).get('Authorization')
      if (authorization === 'Bearer synthetic-refreshed') {
        return Promise.resolve(json(isTable ? tableData : { data: result() }))
      }
      return isTable ? expiredTable.promise : Promise.resolve(json({}, 401))
    })
    vi.stubGlobal('fetch', fetch)
    const search = searchApi(input, new AbortController().signal)
    const table = tableRequest(tablePath, { method: 'GET' })
    const settled = Promise.allSettled([search, table])
    await vi.waitFor(() => expect(fetch.mock.calls.some(([path]) => path === '/api/auth/refresh')).toBe(true))
    if (timing === 'concurrent') {
      expiredTable.resolve(json({}, 401))
      await Promise.resolve()
    }
    refresh.resolve(json({ data: { accessToken: 'synthetic-refreshed' } }))
    if (timing === 'late') {
      await search
      expiredTable.resolve(json({}, 401))
    }
    expect(await settled).toEqual([
      { status: 'fulfilled', value: result() },
      { status: 'fulfilled', value: tableData },
    ])
    expect(fetch.mock.calls.filter(([path]) => path === '/api/auth/refresh')).toHaveLength(1)
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, token: 'synthetic-refreshed' })
  })
  it.each([400, 403, 500])('surfaces HTTP %i without mock fallback', async status => {
    const fetch = vi.fn().mockResolvedValue(json({ error: { message: 'Synthetic error' } }, status))
    vi.stubGlobal('fetch', fetch)
    await expect(searchApi(input, new AbortController().signal)).rejects.toMatchObject({ status })
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('clears auth when refresh cannot recover 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({}, 401)))
    await expect(searchApi(input, new AbortController().signal)).rejects.toMatchObject({ status: 401 })
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })
  it.each([{ data: { items: [] } }, { data: result([], 2) }, { data: result([], 1, 0, 10) },
    { data: { ...result(), items: [{ type: 'card', id: 'invalid' }] } }])('rejects malformed or mismatched response', async response => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(response)))
    await expect(searchApi(input, new AbortController().signal)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
  it('aborts transport and rejects late response across account changes', async () => {
    const late = deferred<Response>()
    const fetch = vi.fn().mockReturnValue(late.promise)
    vi.stubGlobal('fetch', fetch)
    const request = searchApi(input, new AbortController().signal)
    const rejected = expect(request).rejects.toThrow()
    useAuthStore.setState({ user: { id: uuid(11), name: 'Other synthetic', email: 'other@example.test' } })
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
    late.resolve(json({ data: result() }))
    await rejected
  })
  it('validates before transport and propagates caller cancellation', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(searchApi({ ...input, q: ' ' }, new AbortController().signal)).rejects.toThrow()
    const controller = new AbortController()
    controller.abort()
    await expect(searchApi(input, controller.signal)).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
    expect(searchResponseSchema.safeParse({ data: result([]) }).success).toBe(true)
  })
})
