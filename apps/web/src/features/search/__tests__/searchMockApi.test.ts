// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mockApiRequest } from '../../../mock/mockApi'
import { searchApi } from '../searchApi'
import { searchResponseSchema } from '../searchSchema'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../../boards/stores/useBoardStore'
import { searchMockId } from '../mock/searchFixture'
import { uuid } from './fixtures'

const init = { headers: { Authorization: 'Bearer synthetic' } }
const savedBoards = useBoardStore.getState().boards
beforeEach(() => {
  useAuthStore.setState({ user: { id: uuid(10), name: 'Synthetic', email: 'synthetic@example.test' }, token: 'synthetic', isAuthenticated: true })
  useBoardStore.setState({ boards: [{ id: 'board-synthetic', name: 'Thiết kế', workspaceId: 'workspace-synthetic', lists: [] }] })
})
afterEach(() => useBoardStore.setState({ boards: savedBoards }))
describe('search mock HTTP boundary', () => {
  it('uses the same adapter and response validation as production', async () => {
    const response = await searchApi({ q: 'thiet ke', type: 'all', page: 1, limit: 20 }, new AbortController().signal)
    expect(searchResponseSchema.safeParse({ data: response }).success).toBe(true)
    expect(response.items[0].boardId).toBe(searchMockId('board-synthetic'))
  })
  it.each(['q=x', 'q=thiet&page=1e1', 'q=thiet&page=0', 'q=thiet&limit=51', 'q=thiet&q=other', 'q=thiet&unknown=1'])('validates raw mock queries: %s', async query => {
    const response = await mockApiRequest(`/api/search?${query}`, init)
    expect(response.status).toBe(400)
  })
  it('enforces mock authentication and cancellation', async () => {
    expect((await mockApiRequest('/api/search?q=thiet', {})).status).toBe(401)
    const controller = new AbortController(); controller.abort()
    await expect(mockApiRequest('/api/search?q=thiet', { ...init, signal: controller.signal })).rejects.toThrow()
  })
})
