// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest, refreshAccessToken } from '../../../api'
import * as dataMode from '../../../dataMode'
import { apiSessionRevision } from '../apiSession'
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

  it.each([204, 503])('chờ logout HTTP %i trước khi gửi đăng nhập mới', async status => {
    useAuthStore.setState({ user, token: session.accessToken, isAuthenticated: true })
    const newSession = { user: { ...user, id: 'synthetic-user-b' }, accessToken: 'synthetic-access-b' }
    let finishLogout!: (response: Response) => void
    fetchMock.mockReturnValueOnce(new Promise(resolve => { finishLogout = resolve }))
      .mockResolvedValueOnce(json(newSession))

    const logout = useAuthStore.getState().logout()
    const login = useAuthStore.getState().login({ email: user.email, password: 'Synthetic-Only42!' })
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/logout'])

    finishLogout(new Response(null, { status }))
    await logout
    await expect(login).resolves.toBe(true)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/logout', '/api/auth/login'])
    expect(useAuthStore.getState()).toMatchObject({ user: newSession.user, token: newSession.accessToken, errorMessage: null })
  })

  it('hoàn tất refresh đang chạy trước khi gửi logout và đăng nhập mới', async () => {
    useAuthStore.setState({ user, token: session.accessToken, isAuthenticated: true })
    let finishRefresh!: (response: Response) => void
    fetchMock.mockReturnValueOnce(new Promise(resolve => { finishRefresh = resolve }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(session))

    const refresh = refreshAccessToken(apiSessionRevision())
    const logout = useAuthStore.getState().logout()
    const login = useAuthStore.getState().login({ email: user.email, password: 'Synthetic-Only42!' })
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/refresh'])

    finishRefresh(json({ accessToken: 'synthetic-stale-refresh' }))
    await Promise.all([refresh, logout, login])
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/refresh', '/api/auth/logout', '/api/auth/login'])
    expect(useAuthStore.getState()).toMatchObject({ user, token: session.accessToken, isAuthenticated: true })
  })

  it('xóa phiên ngay và gửi logout dù Firebase chưa phản hồi', async () => {
    const fid = 'synthetic-old-installation'
    localStorage.setItem('flowboard-firebase-push-fid', fid)
    localStorage.setItem('flowboard-firebase-push-enabled', 'true')
    useAuthStore.setState({ user, token: session.accessToken, isAuthenticated: true })

    let finishRemoval!: (response: Response) => void
    fetchMock.mockReturnValueOnce(new Promise(resolve => { finishRemoval = resolve }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))

    const logout = useAuthStore.getState().logout()

    expect(useAuthStore.getState()).toMatchObject({ user: null, token: null, isAuthenticated: false })
    expect(localStorage.getItem('flowboard-firebase-push-fid')).toBeNull()
    expect(localStorage.getItem('flowboard-firebase-push-enabled')).toBeNull()
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/push/installations', '/api/auth/logout'])
    const pushRequest = fetchMock.mock.calls[0][1]
    expect(pushRequest).toMatchObject({ method: 'DELETE', body: JSON.stringify({ fid }) })
    expect(new Headers(pushRequest?.headers).get('Authorization')).toBe(`Bearer ${session.accessToken}`)

    localStorage.setItem('flowboard-firebase-push-fid', 'synthetic-new-installation')
    localStorage.setItem('flowboard-firebase-push-enabled', 'true')
    finishRemoval(json({ message: 'Synthetic Firebase failure' }, 503))
    await logout

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(useAuthStore.getState().errorMessage).toBeNull()
    expect(localStorage.getItem('flowboard-firebase-push-fid')).toBe('synthetic-new-installation')
    expect(localStorage.getItem('flowboard-firebase-push-enabled')).toBe('true')
  })
})
