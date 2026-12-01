// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { wsService } from '../../../shared/services/websocket'
import { useBoardSocket } from '../../boards/hooks/useBoardSocket'
import { useBoardStore } from '../../boards/stores/useBoardStore'
import { useNotificationSocket } from './useNotificationSocket'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))

class TestSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 3
  static instances: TestSocket[] = []

  readonly url: string
  readyState = TestSocket.CONNECTING
  onclose?: (event: { code: number; reason: string }) => void

  constructor(url: string) {
    this.url = url
    TestSocket.instances.push(this)
  }

  close(code = 1000) {
    this.readyState = TestSocket.CLOSED
    this.onclose?.({ code, reason: 'Test socket closed' })
  }
}

const fetchMock = vi.fn<typeof fetch>()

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
    vi.stubGlobal('WebSocket', TestSocket)
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
    TestSocket.instances = []
    useAuthStore.setState({
      user: { id: 'u-1', name: 'User', email: 'u@example.test' },
      token: 'expired-token',
      isAuthenticated: true,
    })
  })

  afterEach(() => {
    cleanup()
    wsService.disconnect()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each([4401, 4001])('E09: làm mới phiên trước khi kết nối lại khi WebSocket đóng với mã %s', async (code) => {
    let resolveRefresh!: (response: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { resolveRefresh = resolve }))

    render(<NotificationSocketProbe />)
    expect(TestSocket.instances).toHaveLength(1)

    await act(async () => {
      TestSocket.instances[0].close(code)
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/auth/refresh'])
    expect(TestSocket.instances).toHaveLength(1)

    await act(async () => {
      resolveRefresh(new Response(JSON.stringify({ data: { accessToken: 'fresh-token' } })))
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(TestSocket.instances).toHaveLength(2)
    expect(new URL(TestSocket.instances[1].url).searchParams.get('token')).toBe('fresh-token')
  })

  it('E09: khi máy chủ từ chối làm mới phiên, xóa phiên và dừng kết nối lại', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))

    render(<NotificationSocketProbe />)
    expect(TestSocket.instances).toHaveLength(1)

    await act(async () => {
      TestSocket.instances[0].close(4401)
      await vi.advanceTimersByTimeAsync(60_000)
    })

    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/auth/refresh'])
    expect(TestSocket.instances).toHaveLength(1)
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

  it('refreshes the assignee avatar from a board event, including avatar removal', async () => {
    const boardId = 'board-avatars'
    const member = { id: 'member', fullName: 'Member', email: 'member@example.test', initials: 'M', avatarUrl: null }
    useBoardStore.setState({ boards: [{ id: boardId, name: 'Board', workspaceId: '', role: 'Observer',
      lists: [{ id: 'list', title: 'Doing', cards: [{ id: 'card', title: 'Card', assignees: [member] }] }] }] })
    render(<BoardSocketProbe boardId={boardId} />)
    const avatarOnCard = () => useBoardStore.getState().getBoardById(boardId)?.lists[0].cards[0].assignees?.[0].avatarUrl
    const notify = (changedBoard: string) => act(async () => {
      wsService.emit('member:avatar_changed', { boardId: changedBoard, userId: member.id })
    })
    await notify('another-board')
    expect(fetchMock).not.toHaveBeenCalled()
    for (const avatarUrl of ['https://example.test/new.png', null]) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ ...member, avatarUrl, role: 'Member' }] })))
      await notify(boardId)
      expect(avatarOnCard()).toBe(avatarUrl)
    }
  })
})
