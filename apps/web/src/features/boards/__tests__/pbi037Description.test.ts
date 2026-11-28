// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import * as mode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'

const board = (): Board => ({ id: 'board', workspaceId: 'workspace', name: 'Synthetic', role: 'Member',
  lists: [{ id: 'list', title: 'Synthetic', cards: [{ id: 'card', title: 'Synthetic', description: 'Before' }] }] })
const current = () => useBoardStore.getState().boards[0]
const description = () => current()?.lists[0].cards[0]?.description
const save = () => useBoardStore.getState().updateCardDescription('board', 'card', '**Sau**')
const response = { data: { id: 'card', listId: 'list', title: 'Synthetic', description: '**Sau**' } }

beforeEach(() => {
  vi.spyOn(mode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: { id: 'synthetic', name: 'Synthetic', email: 'synthetic@example.test' }, token: 'synthetic', isAuthenticated: true })
  useBoardStore.setState({ boards: [board()], currentBoardId: 'board', simulateCardError: false })
})
afterEach(() => vi.restoreAllMocks())

it('applies a valid description response while preserving other fields', async () => {
  vi.spyOn(api, 'apiRequest').mockResolvedValue(response)
  expect((await save()).success).toBe(true)
  expect(description()).toBe('**Sau**')
  expect(current().lists[0].cards[0].title).toBe('Synthetic')
})

it.each(['Observer', 'undefined', 'invalid', 'membership', 'board', 'session', 'account', 'logout', 'away-back', 'revoke-restore'])(
  'discards pending description after %s changes', async change => {
    let finish!: (value: unknown) => void
    vi.spyOn(api, 'apiRequest').mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const pending = save()
    const initial = current()
    if (change === 'Observer') useBoardStore.setState({ boards: [{ ...initial, role: 'Observer' }] })
    if (change === 'undefined') useBoardStore.setState({ boards: [{ ...initial, role: undefined }] })
    if (change === 'invalid') useBoardStore.setState({ boards: [{ ...initial, role: 'OWNER' as Board['role'] }] })
    if (change === 'membership') useBoardStore.setState({ boards: [] })
    if (change === 'board' || change === 'away-back') useBoardStore.setState({ currentBoardId: 'other' })
    if (change === 'away-back') useBoardStore.setState({ currentBoardId: 'board' })
    if (change === 'revoke-restore') {
      useBoardStore.setState({ boards: [{ ...initial, role: 'Observer' }] })
      useBoardStore.setState({ boards: [initial] })
    }
    if (change === 'session') useAuthStore.setState({ token: 'synthetic-other' })
    if (change === 'account') useAuthStore.setState({ user: { id: 'other', name: 'Other', email: 'other@example.test' } })
    if (change === 'logout') useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
    finish(response)
    expect((await pending).success).toBe(false)
    expect(description()).not.toBe('**Sau**')
  },
)

it.each([401, 403])('surfaces HTTP %i without fallback or success', async status => {
  vi.spyOn(api, 'apiRequest').mockRejectedValue(new api.ApiError('Synthetic denied', status))
  expect((await save()).success).toBe(false)
  expect(description()).toBe('Before')
  expect(api.apiRequest).toHaveBeenCalledOnce()
})

it.each(['Observer', undefined, 'OWNER'] as const)('blocks new requests for role %s', async role => {
  const request = vi.spyOn(api, 'apiRequest')
  useBoardStore.setState({ boards: [{ ...board(), role: role as Board['role'] }] })
  expect((await save()).success).toBe(false)
  expect(request).not.toHaveBeenCalled()
})
