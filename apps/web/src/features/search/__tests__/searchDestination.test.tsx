// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InvitationDestination } from '../../invitations/InvitationDestination'
import { invitationApi } from '../../invitations/invitationApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../../boards/stores/useBoardStore'
import type { Board } from '../../boards/types/board.types'
import { ApiError } from '../../../api'
import { searchMockId } from '../mock/searchFixture'
import { deferred, uuid } from './fixtures'

const mode = vi.hoisted(() => ({ mock: false }))
vi.mock('../../../dataMode', () => ({ isMockMode: () => mode.mock }))
vi.mock('../../../shared', () => ({ AppHeader: () => <header>Header fixture</header> }))
vi.mock('../../notifications', () => ({ NotificationBell: () => null }))
vi.mock('../../workspaces/pages/WorkspacePage', () => ({ WorkspacePage: () => <h1>Workspace fixture</h1> }))
vi.mock('../../boards/components/KanbanBoard', () => ({ KanbanBoard: ({ board }: { board: Board }) =>
  <section aria-label="Loaded Board"><h1>{board.name}</h1>{board.lists.flatMap(list => list.cards).map(card => <p key={card.id}>{card.title}</p>)}</section> }))
const scope = { type: 'board' as const, id: uuid(1) }
const board: Board = { id: uuid(1), name: 'Synthetic Board', workspaceId: uuid(4), role: 'Member',
  lists: [{ id: uuid(3), title: 'Synthetic List', cards: [{ id: uuid(2), title: 'Synthetic Card' }] }] }
beforeEach(() => {
  mode.mock = false
  sessionStorage.clear()
  useAuthStore.setState({ user: { id: uuid(10), name: 'Synthetic', email: 'synthetic@example.test' }, token: 'synthetic', isAuthenticated: true })
  useBoardStore.setState({ boards: [], currentBoardId: null })
  vi.spyOn(invitationApi, 'board').mockResolvedValue({ id: board.id, name: board.name })
  vi.spyOn(invitationApi, 'members').mockResolvedValue([{ id: uuid(10), fullName: 'Synthetic', email: 'synthetic@example.test', role: 'Member' }])
  vi.spyOn(useBoardStore.getState(), 'fetchBoardListsById').mockImplementation(async id => {
    useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id === id ? { ...item, lists: board.lists } : item) }))
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
describe('direct Board/Card search destinations', () => {
  it('hydrates an uncached Board through authorized metadata/members and active Cards', async () => {
    render(<InvitationDestination scope={scope} cardId={uuid(2)} />)
    expect(await screen.findByRole('heading', { name: board.name })).toBeTruthy()
    expect(screen.getByText('Synthetic Card')).toBeTruthy()
    expect(useBoardStore.getState().currentBoardId).toBe(board.id)
    expect(invitationApi.board).toHaveBeenCalledWith(board.id)
    expect(useBoardStore.getState().fetchBoardListsById).toHaveBeenCalledWith(board.id)
    expect(screen.queryByText(/Không thể mở thẻ này/)).toBeNull()
  })
  it('revalidates a cached Board when navigating to another Card and reports missing/archived Cards', async () => {
    useBoardStore.setState({ boards: [board] })
    const view = render(<InvitationDestination scope={scope} cardId={uuid(2)} />)
    await screen.findByText('Synthetic Card')
    view.rerender(<InvitationDestination scope={scope} cardId={uuid(99)} />)
    await screen.findByText(/Không thể mở thẻ này/)
    expect(useBoardStore.getState().fetchBoardListsById).toHaveBeenCalledTimes(2)
  })
  it.each([403, 404])('hides cached Board content on denied/missing destination (%i)', async status => {
    useBoardStore.setState({ boards: [board] })
    vi.mocked(invitationApi.board).mockRejectedValue(new ApiError('Không tìm thấy Board.', status))
    render(<InvitationDestination scope={scope} cardId={uuid(2)} />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Loaded Board' })).toBeNull()
    expect(screen.queryByText('Synthetic Card')).toBeNull()
  })
  it('ignores late metadata after changing destination', async () => {
    const late = deferred<{ id: string; name: string }>()
    vi.mocked(invitationApi.board).mockReturnValueOnce(late.promise).mockResolvedValueOnce({ id: uuid(9), name: 'Other Board' })
    const view = render(<InvitationDestination scope={scope} cardId={null} />)
    view.rerender(<InvitationDestination scope={{ type: 'board', id: uuid(9) }} cardId={null} />)
    await screen.findByRole('heading', { name: 'Other Board' })
    await act(async () => late.resolve({ id: board.id, name: board.name }))
    expect(useBoardStore.getState().boards.some(item => item.id === board.id)).toBe(false)
  })
  it('resolves mock UUID aliases locally without relaxing production DTO schemas', async () => {
    mode.mock = true
    const mockBoard = { ...board, id: 'legacy-board', lists: [{ id: 'legacy-list', title: 'Todo', cards: [{ id: 'legacy-card', title: 'Synthetic demo Card' }] }] }
    useBoardStore.setState({ boards: [mockBoard] })
    render(<InvitationDestination scope={{ type: 'board', id: searchMockId(mockBoard.id) }} cardId={searchMockId('legacy-card')} />)
    await waitFor(() => expect(useBoardStore.getState().currentBoardId).toBe('legacy-board'))
    expect(screen.getByText('Synthetic demo Card')).toBeTruthy()
    expect(screen.queryByText(/Không thể mở thẻ này/)).toBeNull()
    expect(invitationApi.board).not.toHaveBeenCalled()
  })
})
