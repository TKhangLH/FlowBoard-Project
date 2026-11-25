// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../../../api'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from './useAuthStore'

const user = { id: 'synthetic-user', email: 'qa042@example.invalid', name: 'Synthetic QA', isEmailVerified: true }
const session = { user, accessToken: 'synthetic-access-token' }
const fetchMock = vi.fn<typeof fetch>()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  localStorage.clear()
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false, isLoading: false, errorCode: null, errorMessage: null })
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('auth response compatibility', () => {
  it.each([['legacy', session], ['BE 042 envelope', { data: session }]])('stores a valid %s login response', async (_, body) => {
    fetchMock.mockResolvedValueOnce(json(body))
    expect(await useAuthStore.getState().login({ email: user.email, password: 'Synthetic-Only42!' })).toBe(true)
    expect(useAuthStore.getState()).toMatchObject({ user, token: session.accessToken, isAuthenticated: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([null, { data: null }, { data: { user, accessToken: '' } }, { user: { id: user.id }, accessToken: session.accessToken }])(
    'does not authenticate malformed session %j', async body => {
      fetchMock.mockResolvedValueOnce(json(body))
      expect(await useAuthStore.getState().login({ email: user.email, password: 'Synthetic-Only42!' })).toBe(false)
      expect(useAuthStore.getState()).toMatchObject({ user: null, token: null, isAuthenticated: false })
    },
  )

  it.each([['legacy', { accessToken: session.accessToken }], ['BE 042 envelope', { data: { accessToken: session.accessToken } }]])(
    'refreshes with a %s token response before retrying', async (_, body) => {
      fetchMock.mockResolvedValueOnce(json({ error: { message: 'Expired synthetic session' } }, 401))
        .mockResolvedValueOnce(json(body)).mockResolvedValueOnce(json({ ok: true }))
      const onAccessToken = vi.fn()
      expect(await apiRequest('/api/synthetic-protected', {}, { accessToken: 'synthetic-expired', onAccessToken })).toEqual({ ok: true })
      expect(onAccessToken).toHaveBeenCalledWith(session.accessToken)
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(fetchMock.mock.calls[1][0]).toBe('/api/auth/refresh')
      expect(new Headers(fetchMock.mock.calls[2][1]?.headers).get('Authorization')).toBe(`Bearer ${session.accessToken}`)
    },
  )

  it('logout ngắt kết nối WebSocket và xóa trạng thái người dùng', async () => {
    const { wsService } = await import('../../../shared/services/websocket')
    const disconnectSpy = vi.spyOn(wsService, 'disconnect')
    fetchMock.mockResolvedValueOnce(json({ ok: true }))

    useAuthStore.setState({ user, token: session.accessToken, isAuthenticated: true })
    await useAuthStore.getState().logout()

    expect(disconnectSpy).toHaveBeenCalled()
    expect(useAuthStore.getState()).toMatchObject({ user: null, token: null, isAuthenticated: false })
  })
})
