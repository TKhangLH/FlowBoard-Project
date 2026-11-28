// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { assigneeApi } from '../assignees/assigneeApi'
import type { Board, CardAssignee } from '../types/board.types'
import { CardMembers } from './CardMembers'
import { toggleAssignee } from './assigneeData'

vi.mock('../checklists/CardChecklists', () => ({ CardChecklists: () => null }))
vi.mock('../due-date/CardDueDate', () => ({ CardDueDate: () => null }))
vi.mock('../labels/CardLabels', () => ({ CardLabels: () => null }))
vi.mock('../components/CardActivity', () => ({ CardActivity: () => null }))
vi.mock('../attachments/CardAttachments', () => ({ CardAttachments: () => null }))
vi.mock('../archive/archiveStore', () => ({ useArchiveState: () => ({ data: null }) }))

const candidate: CardAssignee = { id: 'candidate', fullName: 'Synthetic candidate', email: 'candidate@example.test', avatarUrl: null, initials: 'SC' }
const fresh: CardAssignee = { ...candidate, id: 'fresh', fullName: 'Synthetic fresh state' }
const board = (role: Board['role'], assignees: CardAssignee[]): Board => ({ id: 'board', name: 'Synthetic', workspaceId: 'workspace', role,
  lists: [{ id: 'list', title: 'Synthetic', cards: [{ id: 'card', title: 'Synthetic', assignees }] }] })
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function(this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function(this: HTMLDialogElement) { this.open = false } })
  useAuthStore.setState({ user: { id: 'account-a', name: 'Synthetic A', email: 'a@example.test' }, token: 'synthetic-a', isAuthenticated: true })
  useBoardStore.setState({ boards: [board('Member', [])], currentBoardId: 'board' })
  vi.spyOn(assigneeApi, 'members').mockResolvedValue([{ ...candidate, role: 'Member' }])
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
function LiveDetails() {
  const current = useBoardStore(state => state.boards[0])
  return <CardDetailsModal board={current} card={current.lists[0].cards[0]} onClose={() => {}} />
}

const currentCard = () => useBoardStore.getState().boards[0].lists[0].cards[0]
function LiveMembers({ cardId = 'card' }: { cardId?: string }) {
  const current = useBoardStore(state => state.boards[0])
  const card = current.lists[0].cards.find(item => item.id === cardId)!
  return <CardMembers board={current} card={card} />
}
function deferredMutation() {
  let resolve!: (value: CardAssignee[]) => void
  let reject!: (error: Error) => void
  const promise = new Promise<CardAssignee[]>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
async function assignCandidate() {
  fireEvent.click(within(screen.getByRole('region', { name: 'Thành viên' })).getByRole('button', { name: 'Thành viên' }))
  fireEvent.click(await screen.findByRole('checkbox', { name: candidate.fullName }))
}

for (const completion of ['success', 'failure'] as const) {
  for (const change of ['role', 'logout-login', 'board', 'card', 'unmount', 'revoke-restore'] as const) {
    it(`invalidates ${completion} after ${change} even without a replacement cache`, async () => {
      const task = deferredMutation()
      const request = vi.spyOn(assigneeApi, 'toggle').mockReturnValue(task.promise)
      const view = render(<LiveMembers />)
      await assignCandidate()
      const owned = currentCard().assignees
      await act(async () => {
        if (change === 'role' || change === 'revoke-restore') useBoardStore.setState(state => ({ boards: [{ ...state.boards[0], role: 'Observer' }] }))
        if (change === 'revoke-restore') useBoardStore.setState(state => ({ boards: [{ ...state.boards[0], role: 'Member' }] }))
        if (change === 'logout-login') {
          useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
          useAuthStore.setState({ user: { id: 'account-b', name: 'B', email: 'b@example.test' }, token: 'synthetic-b', isAuthenticated: true })
        }
        if (change === 'board') useBoardStore.setState({ currentBoardId: 'other' })
        if (change === 'card') view.rerender(<CardMembers board={board('Member', [])} card={{ id: 'other-card', title: 'Other' }} />)
        if (change === 'unmount') view.unmount()
      })
      await act(async () => {
        if (completion === 'success') task.resolve([candidate])
        else task.reject(new Error('Old synthetic failure'))
      })
      expect(currentCard().assignees).toBe(owned)
      expect(screen.queryByRole('alert')).toBeNull()
      expect(request).toHaveBeenCalledExactlyOnceWith('card', candidate.id, true)
    })
  }

  for (const change of ['role', 'logout-login', 'board', 'card', 'unmount', 'fresh-cache', 'away-back', 'revoke-restore'] as const) {
    it(`ignores late ${completion} after ${change}, preserving current cache and suppressing stale UI errors`, async () => {
      const task = deferredMutation()
      const request = vi.spyOn(assigneeApi, 'toggle').mockReturnValue(task.promise)
      const onError = vi.fn()
      const view = render(<CardMembers board={board('Member', [])} card={currentCard()} onError={onError} />)
      await assignCandidate()
      expect(request).toHaveBeenCalledExactlyOnceWith('card', candidate.id, true)
      await act(async () => {
        if (change === 'role' || change === 'revoke-restore') useBoardStore.setState({ boards: [board('Observer', [fresh])] })
        if (change === 'logout-login') {
          useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
          useAuthStore.setState({ user: { id: 'account-b', name: 'B', email: 'b@example.test' }, token: 'synthetic-b', isAuthenticated: true })
        }
        if (change === 'board' || change === 'away-back') useBoardStore.setState({ currentBoardId: 'other' })
        if (change === 'away-back') useBoardStore.setState({ currentBoardId: 'board' })
        if (change === 'card') view.rerender(<CardMembers board={board('Member', [])} card={{ id: 'other-card', title: 'Other' }} onError={onError} />)
        if (change === 'unmount') view.unmount()
        // Simulate a current refetch/realtime snapshot for the same cached Card.
        useBoardStore.setState({ boards: [board(change === 'role' ? 'Observer' : 'Member', [fresh])] })
      })
      await act(async () => {
        if (completion === 'success') task.resolve([candidate])
        else task.reject(new Error('Old synthetic failure'))
      })
      expect(currentCard().assignees).toEqual([fresh])
      expect(onError).not.toHaveBeenCalled()
      expect(screen.queryByText('Old synthetic failure')).toBeNull()
      expect(request).toHaveBeenCalledTimes(1)
    })
  }

  it(`keeps a newer assignment when the older ${completion} arrives first, without unlocking the newer request`, async () => {
    const older = deferredMutation()
    const newer = deferredMutation()
    const request = vi.spyOn(assigneeApi, 'toggle').mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const onError = vi.fn()
    const view = render(<LiveMembers />)
    await assignCandidate()
    view.unmount()
    await act(async () => useBoardStore.setState({ boards: [board('Member', [fresh])] }))
    const nextView = render(<CardMembers board={board('Member', [fresh])} card={currentCard()} onError={onError} />)
    await assignCandidate()
    expect(request).toHaveBeenCalledTimes(2)
    await act(async () => {
      if (completion === 'success') older.resolve([candidate])
      else older.reject(new Error('Old synthetic failure'))
    })
    await expect(toggleAssignee('board', 'card', 'duplicate', true)).rejects.toThrow('Đang cập nhật')
    expect(request).toHaveBeenCalledTimes(2)
    await act(async () => newer.resolve([fresh, candidate]))
    expect(currentCard().assignees).toEqual([fresh, candidate])
    expect(onError).not.toHaveBeenCalled()
    nextView.unmount()
  })

  it(`preserves a newer completed assignment after an older ${completion}`, async () => {
    const older = deferredMutation()
    const request = vi.spyOn(assigneeApi, 'toggle').mockReturnValueOnce(older.promise).mockResolvedValueOnce([fresh, candidate])
    const view = render(<LiveMembers />)
    await assignCandidate()
    view.unmount()
    await act(async () => useBoardStore.setState({ boards: [board('Member', [fresh])] }))
    render(<LiveMembers />)
    await assignCandidate()
    await waitFor(() => expect(currentCard().assignees).toEqual([fresh, candidate]))
    await act(async () => {
      if (completion === 'success') older.resolve([candidate])
      else older.reject(new Error('Old synthetic failure'))
    })
    expect(currentCard().assignees).toEqual([fresh, candidate])
    expect(request).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })
}

it.each(['success', 'failure'] as const)('preserves other Card fields on a current %s and rolls back a real failure', async completion => {
  const task = deferredMutation()
  const request = vi.spyOn(assigneeApi, 'toggle').mockReturnValue(task.promise)
  const onError = vi.fn()
  render(<CardMembers board={board('Member', [])} card={currentCard()} onError={onError} />)
  await assignCandidate()
  await act(async () => useBoardStore.setState(state => ({ boards: state.boards.map(item => ({ ...item,
    lists: item.lists.map(list => ({ ...list, cards: list.cards.map(card => ({ ...card,
      title: 'Latest title', description: 'Latest description', labelIds: ['new-label'], dueDate: '2026-12-01T00:00:00.000Z',
    })) })),
  })) })))
  await act(async () => {
    if (completion === 'success') task.resolve([candidate])
    else task.reject(new Error('Current synthetic failure'))
  })
  expect(currentCard()).toMatchObject({ title: 'Latest title', description: 'Latest description', labelIds: ['new-label'], dueDate: '2026-12-01T00:00:00.000Z' })
  expect(currentCard().assignees).toEqual(completion === 'success' ? [candidate] : [])
  expect(request).toHaveBeenCalledTimes(1)
  if (completion === 'failure') {
    expect(screen.getByRole('alert').textContent).toBe('Current synthetic failure')
    expect(onError).toHaveBeenCalledExactlyOnceWith('Current synthetic failure')
  } else expect(onError).not.toHaveBeenCalled()
})
for (const change of ['role', 'account'] as const) {
  it(`preserves current cache when an old assignee mutation settles after ${change} changes`, async () => {
    let finish!: (value: CardAssignee[]) => void
    vi.spyOn(assigneeApi, 'toggle').mockImplementation(() => new Promise(resolve => { finish = resolve }))
    render(<LiveDetails />)
    fireEvent.click(within(screen.getByRole('region', { name: 'Thành viên' })).getByRole('button', { name: 'Thành viên' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: candidate.fullName }))
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].assignees).toEqual([{ ...candidate, role: 'Member' }])
    await act(async () => {
      if (change === 'account') useAuthStore.setState({ user: { id: 'account-b', name: 'Synthetic B', email: 'b@example.test' }, token: 'synthetic-b' })
      useBoardStore.setState({ boards: [board(change === 'role' ? 'Observer' : 'Member', [fresh])] })
    })
    expect(screen.queryByRole('checkbox', { name: candidate.fullName })).toBeNull()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].assignees).toEqual([fresh])
    await act(async () => finish([candidate]))
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].assignees).toEqual([fresh])
  })
}
