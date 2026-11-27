// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import { wsService } from '../../../shared/services/websocket'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardSocket } from '../../boards/hooks/useBoardSocket'
import { useBoardStore } from '../../boards/stores/useBoardStore'
import { useNotificationSocket } from './useNotificationSocket'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))

function NotificationSocketProbe() {
  useNotificationSocket(true, false)
  return null
}

function BoardSocketProbe({ boardId }: { boardId: string }) {
  useBoardSocket(boardId)
  return null
}

describe('PBI-034 realtime socket fixes', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(wsService, 'connect').mockImplementation(() => {})
    vi.spyOn(wsService, 'joinBoard').mockImplementation(() => {})
    vi.spyOn(wsService, 'leaveBoard').mockImplementation(() => {})
    useAuthStore.setState({
      user: { id: 'u-1', name: 'User', email: 'u@example.test' },
      token: 'expired-token',
      isAuthenticated: true,
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('E09: khi WS đóng với mã 4401, gọi refreshSessionToken trước khi reconnect WS', async () => {
    const refreshSpy = vi.spyOn(api, 'refreshSessionToken').mockResolvedValueOnce('fresh-token')
    const connectSpy = vi.mocked(wsService.connect)

    render(<NotificationSocketProbe />)
    expect(connectSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      wsService.emit('connection:close', { code: 4401, reason: 'Unauthorized' })
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(refreshSpy).toHaveBeenCalledTimes(1)
    expect(connectSpy).toHaveBeenCalledTimes(2)
  })

  it('E09: khi refreshSessionToken thất bại (null), xóa phiên và không reconnect lặp vô hạn', async () => {
    const refreshSpy = vi.spyOn(api, 'refreshSessionToken').mockResolvedValueOnce(null)
    const connectSpy = vi.mocked(wsService.connect)

    render(<NotificationSocketProbe />)
    expect(connectSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      wsService.emit('connection:close', { code: 4401, reason: 'Unauthorized' })
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(refreshSpy).toHaveBeenCalledTimes(1)
    expect(connectSpy).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('F05: khi WS reconnect lại, re-sync fetchBoardListsById kể cả guest board (workspaceId rỗng)', async () => {
    const fetchListsSpy = vi.fn().mockResolvedValue(undefined)
    useBoardStore.setState({
      boards: [{ id: 'board-guest', name: 'Guest Board', workspaceId: '', role: 'Member', lists: [] }],
      fetchBoardListsById: fetchListsSpy,
    })

    render(<BoardSocketProbe boardId="board-guest" />)

    await act(async () => {
      wsService.emit('connection:reconnected', {})
    })

    expect(fetchListsSpy).toHaveBeenCalledWith('board-guest')
  })
})
