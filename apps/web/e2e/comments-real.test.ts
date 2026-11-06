import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import * as api from '../src/api'
import * as dataMode from '../src/dataMode'
import { useAuthStore } from '../src/features/auth/stores/useAuthStore'
import { commentApi } from '../src/features/boards/comments/commentApi'
import { loadRealFixture } from './comments-real.fixture'

const ids = { workspaceId: '11111111-1111-4111-8111-111111111111',
  boardId: '22222222-2222-4222-8222-222222222222', listId: '33333333-3333-4333-8333-333333333333',
  cardId: '44444444-4444-4444-8444-444444444444' }
let metadata: MockInstance<typeof api.apiRequest>
let comments: MockInstance<typeof commentApi.getCardComments>
beforeEach(() => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: { id: 'synthetic-user', name: 'Synthetic', email: 'test@example.invalid' },
    token: 'synthetic-token', isAuthenticated: true })
  metadata = vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: [
    { id: ids.boardId, workspaceId: ids.workspaceId, name: 'Synthetic fixture', role: 'Member' },
  ] })
  comments = vi.spyOn(commentApi, 'getCardComments').mockResolvedValue([])
})
afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
})

describe('FE018 harness preparation — simulated only', () => {
  it('does no HTTP before synthetic-environment confirmation', async () => {
    await expect(loadRealFixture(ids, false)).rejects.toThrow()
    expect(metadata).not.toHaveBeenCalled(); expect(comments).not.toHaveBeenCalled()
  })
  it('rejects mock mode, demo IDs and missing sessions before HTTP', async () => {
    vi.mocked(dataMode.isMockMode).mockReturnValue(true)
    await expect(loadRealFixture(ids, true)).rejects.toThrow()
    vi.mocked(dataMode.isMockMode).mockReturnValue(false)
    await expect(loadRealFixture({ ...ids, cardId: 'mvp-c1' }, true)).rejects.toThrow()
    useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
    await expect(loadRealFixture(ids, true)).rejects.toThrow()
    expect(metadata).not.toHaveBeenCalled(); expect(comments).not.toHaveBeenCalled()
  })
  it.each(['Member', 'Observer', 'Admin'])('uses BE metadata role %s and validates the exact card UUID', async role => {
    metadata.mockResolvedValue({ data: [{ id: ids.boardId, workspaceId: ids.workspaceId, name: 'Synthetic', role }] })
    const loaded = await loadRealFixture(ids, true)
    expect(loaded.board.role).toBe(role)
    expect(loaded.card.id).toBe(ids.cardId)
    expect(comments).toHaveBeenCalledWith(ids.cardId)
  })
  it('refuses an inaccessible card instead of substituting a demo fixture', async () => {
    comments.mockRejectedValue(new api.ApiError('Missing', 404, 'CARD_NOT_FOUND'))
    await expect(loadRealFixture(ids, true)).rejects.toMatchObject({ code: 'CARD_NOT_FOUND' })
  })
  it('refuses missing/invalid board membership before reading comments', async () => {
    metadata.mockResolvedValue({ data: [{ id: ids.boardId, workspaceId: ids.workspaceId, name: 'Synthetic', role: 'Owner' }] })
    await expect(loadRealFixture(ids, true)).rejects.toThrow()
    expect(comments).not.toHaveBeenCalled()
  })
  it('discards fixture bootstrap if the account changes while metadata is loading', async () => {
    let resolve!: (response: unknown) => void
    metadata.mockReturnValue(new Promise(done => { resolve = done }))
    const pending = expect(loadRealFixture(ids, true)).rejects.toThrow()
    useAuthStore.setState({ user: { id: 'other', name: 'Other', email: 'other@example.invalid' } })
    resolve({ data: [{ id: ids.boardId, workspaceId: ids.workspaceId, name: 'Synthetic', role: 'Admin' }] })
    await pending
    expect(comments).not.toHaveBeenCalled()
  })
})
