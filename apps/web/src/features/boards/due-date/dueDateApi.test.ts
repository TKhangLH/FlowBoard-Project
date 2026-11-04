import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { dueDateApi, dueDateRequestSchema, type DueDateCardDto } from './dueDateApi'

const cardId = '11111111-1111-4111-8111-111111111111'
const listId = '22222222-2222-4222-8222-222222222222'
const timestamp = '2026-11-04T00:00:00.000Z'
const dto = (dueDate: string | null): DueDateCardDto => ({
  id: cardId, listId, title: 'Synthetic Card', position: 'a0', dueDate,
  createdAt: timestamp, updatedAt: timestamp,
})
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
})
const failure = (code: string, message: string, status: number) => json({ error: { code, message } }, status)

// Isolated mock transport for contract 017, not an enabled endpoint in the app.
function contractMock() {
  return vi.fn(async (path: string, init: RequestInit) => {
    expect(path).toBe(`/api/cards/${cardId}/due-date`)
    expect(init.method).toBe('PATCH')
    expect(init.credentials).toBe('include')
    const headers = new Headers(init.headers)
    expect(headers.get('Authorization')).toBe('Bearer synthetic-token')
    expect(headers.get('Content-Type')).toBe('application/json')
    const body = dueDateRequestSchema.parse(JSON.parse(init.body as string))
    return json({ data: dto(body.dueDate) })
  })
}

beforeEach(() => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ token: 'synthetic-token', isAuthenticated: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
})

describe('prepared due date adapter through the existing API client', () => {
  it('sends UTC ISO, reads data, and sends explicit null for removal without adding reads', async () => {
    const transport = contractMock()
    vi.stubGlobal('fetch', transport)
    const utc = '2026-12-30T10:00:00.000Z'
    await expect(dueDateApi.update(cardId, '2026-12-30T17:00:00+07:00')).resolves.toEqual(dto(utc))
    expect(JSON.parse(transport.mock.calls[0][1].body as string)).toEqual({ dueDate: utc })
    await expect(dueDateApi.update(cardId, null)).resolves.toEqual(dto(null))
    expect(JSON.parse(transport.mock.calls[1][1].body as string)).toEqual({ dueDate: null })
    expect(transport).toHaveBeenCalledTimes(2)
  })

  it.each([
    [400, 'VALIDATION_ERROR'], [403, 'FORBIDDEN'], [404, 'CARD_NOT_FOUND'], [503, 'SERVICE_UNAVAILABLE'],
  ])('preserves error.code/message for HTTP %s without local fallback', async (status, code) => {
    const transport = vi.fn().mockResolvedValue(failure(code as string, 'Synthetic server message', status as number))
    vi.stubGlobal('fetch', transport)
    await expect(dueDateApi.update(cardId, null)).rejects.toMatchObject({
      name: 'ApiError', status, code, message: 'Synthetic server message',
    })
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('uses client refresh and updates the session token before retrying', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(failure('UNAUTHENTICATED', 'Expired', 401))
      .mockResolvedValueOnce(json({ data: { accessToken: 'synthetic-refreshed' } }))
      .mockResolvedValueOnce(json({ data: dto(null) }))
    vi.stubGlobal('fetch', transport)
    await expect(dueDateApi.update(cardId, null)).resolves.toEqual(dto(null))
    expect(transport.mock.calls.map(call => call[0])).toEqual([
      `/api/cards/${cardId}/due-date`, '/api/auth/refresh', `/api/cards/${cardId}/due-date`,
    ])
    expect(new Headers(transport.mock.calls[2][1].headers).get('Authorization')).toBe('Bearer synthetic-refreshed')
    expect(useAuthStore.getState().token).toBe('synthetic-refreshed')
  })

  it('clears authentication after a final 401', async () => {
    const transport = vi.fn().mockResolvedValue(failure('UNAUTHENTICATED', 'Sign in again', 401))
    vi.stubGlobal('fetch', transport)
    await expect(dueDateApi.update(cardId, null)).rejects.toMatchObject({ code: 'UNAUTHENTICATED', message: 'Sign in again' })
    expect(useAuthStore.getState()).toMatchObject({ token: null, isAuthenticated: false })
  })

  it('accepts an optional isOverdue snapshot, including false after removal', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ data: { ...dto(null), isOverdue: false } })))
    await expect(dueDateApi.update(cardId, null)).resolves.toMatchObject({ dueDate: null, isOverdue: false })
  })

  it.each([
    dto(null), { data: { ...dto(null), id: listId } }, { data: { ...dto(null), dueDate: '2026-12-30T17:00:00' } },
  ])('rejects malformed or mismatched responses', async response => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(response)))
    await expect(dueDateApi.update(cardId, null)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it.each(['2026-12-30T17:00:00', '2026-02-30T17:00:00Z', ''])('rejects invalid request %s before transport', async dueDate => {
    const transport = vi.fn()
    vi.stubGlobal('fetch', transport)
    await expect(dueDateApi.update(cardId, dueDate)).rejects.toThrow()
    expect(transport).not.toHaveBeenCalled()
  })
})
