import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api'
import * as mode from '../../dataMode'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi, invitationError, parseInviteEmails } from './invitationApi'

const fetchMock = vi.fn<typeof fetch>()
const scope = { type: 'board', id: '11111111-1111-4111-8111-111111111111' } as const
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
beforeEach(() => {
  vi.spyOn(mode, 'isMockMode').mockReturnValue(false)
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  useAuthStore.setState({ user: { id: 'synthetic', email: 'one@example.invalid', name: 'Synthetic' }, token: 'synthetic-access', isAuthenticated: true })
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
describe('PBI-045 API adapter — simulated transport', () => {
  it('normalizes and dedupes without losing plus tags or dots; bounds before dedupe', () => {
    expect(parseInviteEmails(' One.Name+tag@Example.invalid; one.name+tag@example.invalid\nsecond@example.invalid ')).toEqual(['one.name+tag@example.invalid', 'second@example.invalid'])
    expect(() => parseInviteEmails('one@example.invalid '.repeat(51))).toThrow()
    expect(() => parseInviteEmails('valid@example.invalid,invalid')).toThrow()
    expect(() => parseInviteEmails('')).toThrow()
  })
  it('rejects roles from the wrong scope before HTTP', () => {
    expect(() => invitationApi.email(scope, ['one@example.invalid'], 'MEMBER')).toThrow()
    expect(() => invitationApi.link({ ...scope, type: 'workspace' }, 'Observer')).toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('preserves conflict message and offending email from the real error envelope', async () => {
    fetchMock.mockResolvedValue(response({ error: { code: 'CONFLICT', message: 'Email này đã là thành viên của Board', details: { email: 'one@example.invalid' } } }, 409))
    try { await invitationApi.email(scope, ['one@example.invalid'], 'Member'); expect.unreachable() }
    catch (err) {
      expect(err).toBeInstanceOf(ApiError)
      expect(invitationError(err)).toBe('Email này đã là thành viên của Board (one@example.invalid)')
    }
    const [path, init] = fetchMock.mock.calls[0]
    expect(path).toBe(`/api/boards/${scope.id}/invitations/email`)
    expect(init?.body).toBe(JSON.stringify({ emails: ['one@example.invalid'], role: 'Member' }))
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer synthetic-access')
    expect(init?.referrerPolicy).toBe('no-referrer')
  })
  it('does not send auth or refresh on public preview, and validates the response', async () => {
    fetchMock.mockResolvedValue(response({ data: { scopeType: 'board', name: 'Synthetic', role: 'Member', expiresAt: '2030-01-01T00:00:00.000Z', requiresAuth: true } }))
    await invitationApi.preview('a'.repeat(43))
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).has('Authorization')).toBe(false)
    fetchMock.mockResolvedValue(response({ data: { token: 'not-a-preview' } }))
    await expect(invitationApi.preview('a'.repeat(43))).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
  it('refreshes the current session and retries with its new access token', async () => {
    fetchMock.mockResolvedValueOnce(response({ error: { message: 'Expired' } }, 401))
      .mockResolvedValueOnce(response({ data: { accessToken: 'synthetic-refreshed' } }))
      .mockResolvedValueOnce(response({ data: [] }))
    expect(await invitationApi.list(scope)).toEqual([])
    expect(useAuthStore.getState().token).toBe('synthetic-refreshed')
    expect(new Headers(fetchMock.mock.calls[2][1]?.headers).get('Authorization')).toBe('Bearer synthetic-refreshed')
  })
  it('rejects late responses after logout/login, including the same account', async () => {
    let resolve!: (value: Response) => void
    fetchMock.mockReturnValue(new Promise(done => { resolve = done }))
    const pending = expect(invitationApi.list(scope)).rejects.toMatchObject({ code: 'SESSION_CHANGED' })
    useAuthStore.setState({ isAuthenticated: false })
    useAuthStore.setState({ isAuthenticated: true })
    resolve(response({ data: [] }))
    await pending
  })
})
