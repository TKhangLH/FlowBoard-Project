// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { wsService } from '../../../shared/services/websocket'
import { useNotificationSocket } from '../hooks/useNotificationSocket'
import { useNotificationStore } from '../stores/useNotificationStore'
import { notificationApi } from '../api/notificationApi'
import * as dataMode from '../../../dataMode'

class ReviewSocket {
  static CONNECTING = 0
  static OPEN = 1
  static instances: ReviewSocket[] = []
  readyState = 0
  onopen?: () => void
  onclose?: (event: { code: number; reason: string }) => void
  onmessage?: (event: { data: string }) => void
  onerror?: (event: unknown) => void
  constructor(_url: string) { ReviewSocket.instances.push(this) }
  send(_data: string) {}
  close() { this.readyState = 3; this.onclose?.({ code: 1000, reason: '' }) }
  open() { this.readyState = 1; this.onopen?.() }
}
const login = (id: string) => useAuthStore.setState({ user: { id, name: id, email: `${id}@example.invalid` },
  token: `synthetic-${id}`, isAuthenticated: true })

afterEach(() => {
  cleanup(); wsService.disconnect(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals()
})

it.each(['success', 'failure'])('keeps a newly connected B session alive when A refresh completes with %s', async outcome => {
  vi.useFakeTimers()
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  vi.stubGlobal('WebSocket', ReviewSocket)
  ReviewSocket.instances = []
  let complete!: (response: Response) => void
  const refresh = new Promise<Response>(resolve => { complete = resolve })
  vi.stubGlobal('fetch', vi.fn(() => refresh))
  const count = vi.spyOn(notificationApi, 'getUnreadCount').mockResolvedValue(0)
  login('review-A')
  const hook = renderHook(() => useNotificationSocket())
  const old = ReviewSocket.instances[0]
  old.open(); old.readyState = 3
  old.onclose?.({ code: 4401, reason: 'Synthetic expiry' })
  await vi.advanceTimersByTimeAsync(0)
  hook.unmount()
  login('review-B')
  renderHook(() => useNotificationSocket())
  const current = ReviewSocket.instances[1]
  current.open()
  complete(new Response(JSON.stringify({ accessToken: 'synthetic-old-A' }), { status: outcome === 'success' ? 200 : 401 }))
  await vi.advanceTimersByTimeAsync(0)
  old.onopen?.(); old.onclose?.({ code: 1006, reason: 'Delayed A close' }); old.onerror?.(new Error('Old A error'))
  old.onmessage?.({ data: JSON.stringify({ type: 'notification:read_all', payload: { unreadCount: 77 } }) })
  await vi.advanceTimersByTimeAsync(40000)
  expect(useAuthStore.getState()).toMatchObject({ user: { id: 'review-B' }, token: 'synthetic-review-B', isAuthenticated: true })
  expect(useNotificationStore.getState().unreadCount).toBe(0)
  expect(current.readyState).toBe(1)
  expect(wsService.isConnected()).toBe(true)
  expect(ReviewSocket.instances).toHaveLength(2)
  expect(count).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})
