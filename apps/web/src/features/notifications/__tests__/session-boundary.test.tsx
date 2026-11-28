// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { apiRequest } from '../../../api'
import { useAuthStore, getApiAuthOptions } from '../../auth/stores/useAuthStore'
import { apiSessionRevision, publishApiAccessToken } from '../../auth/apiSession'
import * as dataMode from '../../../dataMode'
import { wsService } from '../../../shared/services/websocket'
import { useNotificationSocket } from '../hooks/useNotificationSocket'
import { notificationApi } from '../api/notificationApi'
import { useNotificationStore } from '../stores/useNotificationStore'
import type { InAppNotificationDto } from '../types/notification.types'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const user = (id: string) => ({ id, name: `Synthetic ${id}`, email: `${id}@example.invalid` })
const login = (id: string) => useAuthStore.setState({ user: user(id), token: `synthetic-${id}`, isAuthenticated: true })
const item: InAppNotificationDto = {
  id: 'synthetic-notification-A', userId: 'A', actorUserId: null, type: 'card_assigned',
  title: 'Private fixture A', message: 'Synthetic only', boardId: null, cardId: null,
  commentId: null, isRead: false, readAt: null, createdAt: '2026-11-28T00:00:00Z',
}
const pageA = { items: [item], unreadCount: 21, total: 21, hasMore: true, limit: 20, offset: 0 }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

class Socket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 3
  static instances: Socket[] = []
  readyState = 0
  sent: string[] = []
  onopen?: () => void
  onclose?: (event: { code: number; reason: string }) => void
  onmessage?: (event: { data: string }) => void
  onerror?: (event: unknown) => void
  readonly url: string
  constructor(url: string) { this.url = url; Socket.instances.push(this) }
  open() { this.readyState = 1; this.onopen?.() }
  close(code = 1000) { this.readyState = 3; this.onclose?.({ code, reason: 'Synthetic close' }) }
  send(data: string) { this.sent.push(data) }
}
const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  wsService.disconnect()
  Socket.instances = []
  login('A')
  useNotificationStore.setState({ notifications: [], unreadCount: 0, total: 0, hasMore: false,
    isLoading: false, error: null, filter: 'all', minimumRevisions: new Map() })
})
afterEach(() => {
  cleanup()
  wsService.leaveBoard('synthetic-board')
  wsService.disconnect()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([-1, 2])('refreshes a JWT expiring in %s seconds before opening a WebSocket', async secondsUntilExpiry => {
  const expiresAt = Math.floor(Date.now() / 1000) + secondsUntilExpiry
  const oldToken = `synthetic.${btoa(JSON.stringify({ exp: expiresAt })).replace(/=+$/, '')}.signature`
  useAuthStore.setState({ token: oldToken })
  const refresh = deferred<Response>()
  fetchMock.mockReturnValueOnce(refresh.promise)

  wsService.connect()
  wsService.joinBoard('synthetic-board')
  await vi.advanceTimersByTimeAsync(0)
  window.dispatchEvent(new Event('online'))
  wsService.connect()
  expect(Socket.instances).toHaveLength(0)
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/auth/refresh'])

  refresh.resolve(json({ accessToken: 'synthetic-fresh-jwt' }))
  await vi.advanceTimersByTimeAsync(0)
  expect(Socket.instances).toHaveLength(1)
  expect(new URL(Socket.instances[0].url).searchParams.get('token')).toBe('synthetic-fresh-jwt')
  Socket.instances[0].open()
  expect(Socket.instances[0].sent).toContain(JSON.stringify({ type: 'join_board', boardId: 'synthetic-board' }))
})

it.each([4401, 4001])('refreshes once for close %s with multiple subscribers, then rejoins and resyncs', async code => {
  const refresh = deferred<Response>()
  fetchMock.mockReturnValueOnce(refresh.promise)
  const count = vi.spyOn(notificationApi, 'getUnreadCount').mockResolvedValue(0)
  const first = renderHook(() => useNotificationSocket())
  renderHook(() => useNotificationSocket())
  wsService.joinBoard('synthetic-board')
  Socket.instances[0].open()
  Socket.instances[0].close(code)
  await vi.advanceTimersByTimeAsync(1000)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/refresh')
  expect(Socket.instances).toHaveLength(1)
  first.unmount()
  refresh.resolve(json({ data: { accessToken: 'synthetic-rotated' } }))
  await vi.advanceTimersByTimeAsync(0)
  expect(Socket.instances).toHaveLength(2)
  expect(Socket.instances[1].url).toContain('synthetic-rotated')
  act(() => Socket.instances[1].open())
  expect(Socket.instances[1].sent).toContain(JSON.stringify({ type: 'join_board', boardId: 'synthetic-board' }))
  expect(count).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

it('shares the HTTP refresh flight and blocks online/connect while refreshing', async () => {
  const refresh = deferred<Response>()
  fetchMock.mockImplementation(async path => path === '/api/auth/refresh' ? refresh.promise : json({}, 401))
  wsService.connect()
  Socket.instances[0].open()
  Socket.instances[0].close(4401)
  const http = apiRequest('/api/synthetic', {}, getApiAuthOptions())
  await vi.advanceTimersByTimeAsync(0)
  window.dispatchEvent(new Event('online'))
  wsService.connect()
  expect(Socket.instances).toHaveLength(1)
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/auth/refresh')).toHaveLength(1)
  fetchMock.mockImplementation(async () => json({ ok: true }))
  refresh.resolve(json({ accessToken: 'synthetic-new' }))
  await expect(http).resolves.toEqual({ ok: true })
  await vi.advanceTimersByTimeAsync(0)
  expect(Socket.instances).toHaveLength(2)
})

it.each(['unauthorized', 'network', 'malformed'])('stops reconnect after %s refresh failure', async failure => {
  fetchMock.mockImplementation(async () => {
    if (failure === 'network') throw new TypeError('Synthetic offline')
    return failure === 'unauthorized' ? json({}, 401) : json({ data: {} })
  })
  renderHook(() => useNotificationSocket())
  Socket.instances[0].open()
  Socket.instances[0].close(4401)
  await vi.advanceTimersByTimeAsync(10000)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(useAuthStore.getState().isAuthenticated).toBe(false)
  expect(Socket.instances).toHaveLength(1)
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['before-start', 'in-flight'])('invalidates refresh at logout (%s), ignores stale frames and does not overwrite B', async timing => {
  const refresh = deferred<Response>()
  const logout = deferred<Response>()
  fetchMock.mockImplementation(path => path === '/api/auth/refresh' ? refresh.promise : logout.promise)
  renderHook(() => useNotificationSocket())
  const old = Socket.instances[0]
  old.open()
  old.close(4401)
  if (timing === 'in-flight') {
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/auth/refresh')).toHaveLength(1)
  }
  const pendingLogout = useAuthStore.getState().logout()
  expect(useAuthStore.getState().isAuthenticated).toBe(false)
  login('B')
  old.onmessage?.({ data: JSON.stringify({ type: 'notification:new', payload: { notification: item, unreadCount: 21 } }) })
  refresh.resolve(json({ accessToken: 'synthetic-stale-A' }))
  logout.resolve(json({}))
  await pendingLogout
  await vi.advanceTimersByTimeAsync(2000)
  expect(useAuthStore.getState()).toMatchObject({ user: user('B'), token: 'synthetic-B', isAuthenticated: true })
  expect(useNotificationStore.getState().notifications).toEqual([])
  expect(Socket.instances).toHaveLength(1)
  expect(vi.getTimerCount()).toBe(0)
})

it('ignores old list/count responses even when B has not requested notifications', async () => {
  const list = deferred<typeof pageA>()
  const count = deferred<number>()
  vi.spyOn(notificationApi, 'getNotifications').mockReturnValue(list.promise)
  vi.spyOn(notificationApi, 'getUnreadCount').mockReturnValue(count.promise)
  const pending = [useNotificationStore.getState().fetchNotifications(true), useNotificationStore.getState().fetchUnreadCount()]
  login('B')
  list.resolve(pageA)
  count.resolve(21)
  await Promise.all(pending)
  expect(useNotificationStore.getState()).toMatchObject({ notifications: [], unreadCount: 0, total: 0, hasMore: false, isLoading: false })
})

it('cancels a network reconnect timer on logout and ignores a delayed close callback', async () => {
  fetchMock.mockResolvedValue(json({}))
  wsService.connect()
  const old = Socket.instances[0]
  old.open()
  old.close(1006)
  await useAuthStore.getState().logout()
  old.onclose?.({ code: 1006, reason: 'Delayed synthetic event' })
  await vi.advanceTimersByTimeAsync(40000)
  expect(Socket.instances).toHaveLength(1)
  expect(vi.getTimerCount()).toBe(0)
})

it('clears all notification session state before B requests finish or fail', async () => {
  vi.spyOn(notificationApi, 'getNotifications').mockResolvedValueOnce(pageA).mockRejectedValueOnce(new Error('Synthetic B outage'))
  await useNotificationStore.getState().fetchNotifications(true)
  useNotificationStore.setState({ filter: 'unread', minimumRevisions: new Map([[item.id, 5]]) })
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
  expect(useNotificationStore.getState()).toMatchObject({ notifications: [], unreadCount: 0, total: 0,
    hasMore: false, isLoading: false, error: null, filter: 'all', minimumRevisions: new Map() })
  login('B')
  await useNotificationStore.getState().fetchNotifications(true)
  expect(useNotificationStore.getState()).toMatchObject({ notifications: [], unreadCount: 0, total: 0, hasMore: false, filter: 'all' })
})

it.each(['resolve', 'reject'])('ignores stale list/count completion (%s) without unlocking B pagination', async outcome => {
  const list = deferred<typeof pageA>()
  const count = deferred<number>()
  const b = deferred<typeof pageA>()
  vi.spyOn(notificationApi, 'getNotifications').mockReturnValueOnce(list.promise).mockReturnValueOnce(b.promise)
  vi.spyOn(notificationApi, 'getUnreadCount').mockReturnValueOnce(count.promise)
  const oldList = useNotificationStore.getState().fetchNotifications(true)
  const oldCount = useNotificationStore.getState().fetchUnreadCount()
  login('B')
  const newList = useNotificationStore.getState().fetchNotifications(true)
  if (outcome === 'resolve') { list.resolve(pageA); count.resolve(21) }
  else { list.reject(new Error('Synthetic A failure')); count.reject(new Error('Synthetic A failure')) }
  await Promise.all([oldList, oldCount])
  expect(useNotificationStore.getState()).toMatchObject({ notifications: [], unreadCount: 0, isLoading: true, error: null })
  b.resolve({ ...pageA, items: [], total: 0, unreadCount: 0, hasMore: false })
  await newList
})

it.each(['one', 'all'])('does not rollback or refetch A mutations (%s) into B', async mode => {
  const mutation = deferred<never>()
  const list = vi.spyOn(notificationApi, 'getNotifications').mockResolvedValue(pageA)
  const count = vi.spyOn(notificationApi, 'getUnreadCount').mockResolvedValue(21)
  vi.spyOn(notificationApi, 'markAsRead').mockReturnValue(mutation.promise)
  vi.spyOn(notificationApi, 'markAllAsRead').mockReturnValue(mutation.promise)
  useNotificationStore.setState({ notifications: [item], unreadCount: 21, total: 21, hasMore: true })
  const pending = mode === 'one' ? useNotificationStore.getState().markAsRead(item.id) : useNotificationStore.getState().markAllAsRead()
  login('B')
  mutation.reject(new Error('Synthetic old mutation failure'))
  await pending
  expect(useNotificationStore.getState()).toMatchObject({ notifications: [], unreadCount: 0, total: 0 })
  expect(list).not.toHaveBeenCalled()
  expect(count).not.toHaveBeenCalled()
})

it('preserves cache, filter and pending requests on same-session refresh and profile metadata', async () => {
  const list = deferred<typeof pageA>()
  vi.spyOn(notificationApi, 'getNotifications').mockReturnValue(list.promise)
  useNotificationStore.setState({ notifications: [item], unreadCount: 21, filter: 'unread' })
  const pending = useNotificationStore.getState().fetchNotifications(true)
  const revision = apiSessionRevision()
  publishApiAccessToken(revision, 'synthetic-rotated')
  useAuthStore.setState({ user: { ...user('A'), name: 'Updated synthetic name' } })
  expect(apiSessionRevision()).toBe(revision)
  expect(useNotificationStore.getState()).toMatchObject({ notifications: [item], filter: 'unread', unreadCount: 21 })
  list.resolve(pageA)
  await pending
  expect(useNotificationStore.getState()).toMatchObject({ notifications: [item], isLoading: false, total: 21 })
})
