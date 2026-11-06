// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import * as mode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'

const dto = { id: 'card', listId: 'todo', title: 'New', position: 'a0', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
const board = () => useBoardStore.getState().boards[0]
const card = () => board().lists.flatMap(list => list.cards)[0]
const rename = () => useBoardStore.getState().renameCard('board', 'card', 'New')
beforeEach(() => {
  vi.spyOn(mode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: null, token: 'synthetic-023', isAuthenticated: true })
  useBoardStore.setState({ currentBoardId: 'board', boards: [{ id: 'board', workspaceId: 'ws', name: 'Test', role: 'Member', lists: [
    { id: 'todo', title: 'Todo', cards: [{ id: 'card', title: 'Old', labelIds: ['bug'] }] }, { id: 'doing', title: 'Doing', cards: [] },
  ] }] })
})
afterEach(() => vi.restoreAllMocks())

it.each([{ data: {} }, { data: { ...dto, id: 'other' } }, { data: { ...dto, title: 'Wrong' } }, { data: { ...dto, position: 'bad key' } }])('rejects invalid rename responses without changing cached data: %j', async response => {
  vi.spyOn(api, 'apiRequest').mockResolvedValue(response)
  expect((await rename()).success).toBe(false)
  expect(card().title).toBe('Old')
})

it('serializes renames and preserves concurrent move/field changes', async () => {
  let resolve!: (response: unknown) => void
  vi.spyOn(api, 'apiRequest').mockImplementation(() => new Promise(done => { resolve = done }))
  const pending = rename()
  expect((await rename()).success).toBe(false)
  const item = board()
  useBoardStore.setState({ boards: [{ ...item, lists: [{ ...item.lists[0], cards: [] }, {
    ...item.lists[1], cards: [{ ...card(), position: 'aK', dueDate: '2026-12-31T00:00:00.000Z', labelIds: ['latest'] }],
  }] }] })
  resolve({ data: dto })
  expect((await pending).success).toBe(true)
  expect(board().lists[0].cards).toHaveLength(0)
  expect(card()).toMatchObject({ title: 'New', position: 'aK', labelIds: ['latest'], dueDate: '2026-12-31T00:00:00.000Z' })
})

it.each(['session', 'permission', 'title', 'navigation'])('ignores obsolete responses after %s changes', async change => {
  let resolve!: (response: unknown) => void
  vi.spyOn(api, 'apiRequest').mockImplementation(() => new Promise(done => { resolve = done }))
  const pending = rename()
  if (change === 'session') useAuthStore.setState({ token: 'other-session' })
  if (change === 'permission') useBoardStore.setState({ boards: [{ ...board(), role: 'Observer' }] })
  if (change === 'navigation') useBoardStore.setState({ currentBoardId: 'other' })
  if (change === 'title') useBoardStore.setState({ boards: [{ ...board(), lists: [{ ...board().lists[0], cards: [{ ...card(), title: 'Latest' }] }] }] })
  resolve({ data: dto })
  expect((await pending).success).toBe(false)
  expect(card().title).toBe(change === 'title' ? 'Latest' : 'Old')
})
