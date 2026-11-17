// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import { KanbanBoard } from '../components/KanbanBoard'
import { dueDateData } from './dueDateData'
import { DUE_DATE_ERROR, DUE_DATE_UNSAVED, parseDueDate } from './dueDate'
import { DueDateBadge } from './DueDateBadge'
import { boardMoveController } from '../dnd/storePort'
import { intentAt } from '../dnd/model'
import { useDueDate } from './useDueDate'
import * as api from '../../../api'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'

const initial = (id = 'due'): Board => ({ id, name: id, workspaceId: 'synthetic', role: 'Member', labels: [{ id: 'bug', name: 'Bug', color: 'red' }],
  lists: [{ id: 'doing', title: 'Doing', cards: [{ id: `${id}-card`, title: 'Alpha', labelIds: ['bug'] }, { id: 'beta', title: 'Beta' }] },
    { id: 'done', title: 'Done', cards: [] }, { id: 'last', title: 'Unfinished', cards: [] }] })
const input = { date: '2026-12-30', time: '17:00' }
const board = () => useBoardStore.getState().boards[0]
const card = () => board().lists.flatMap(list => list.cards).find(item => item.id === 'due-card')!
function LiveBoard() {
  const current = useBoardStore(state => state.boards[0])
  return <KanbanBoard board={current} onBack={() => {}} />
}
function openEditor() {
  const cardElement = screen.getByText('Alpha').closest('li')
  if (!cardElement) throw new Error('Không tìm thấy bề mặt thẻ Alpha.')
  fireEvent.click(cardElement)
  fireEvent.click(screen.getByRole('button', { name: 'Ngày hết hạn' }))
}
function fill(date = input.date, time = input.time) {
  fireEvent.change(screen.getByLabelText('Ngày', { exact: true }), { target: { value: date } })
  fireEvent.change(screen.getByLabelText('Giờ', { exact: true }), { target: { value: time } })
}
async function submit(name = 'Lưu') {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
}
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false } })
  useBoardStore.setState({ boards: [initial(), initial('other')] })
  useAuthStore.setState({ token: 'synthetic-token', isAuthenticated: true })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('due date data boundary through the contract mock', () => {
  it('sets/updates/deletes by Board/Card ID without overwriting latest title/labels or other cards', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const other = useBoardStore.getState().boards[1]
    const beta = board().lists[0].cards[1]
    expect((await dueDateData.save('due', 'due-card', input)).success).toBe(true)
    expect(card().dueDate).toBe(parseDueDate(input))
    // Simulates an inline edit/label change while the date picker was open.
    useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id === 'due' ? { ...item,
      lists: item.lists.map(list => ({ ...list, cards: list.cards.map(current => current.id === 'due-card' ? { ...current, title: 'Latest', labelIds: ['bug', 'new'] } : current) })),
    } : item) }))
    await dueDateData.save('due', 'due-card', { date: '2026-12-31', time: '10:00' })
    expect(card()).toMatchObject({ title: 'Latest', labelIds: ['bug', 'new'], dueDateUnsaved: false })
    await dueDateData.remove('due', 'due-card')
    expect(card().dueDate).toBeNull()
    expect(card().title).toBe('Latest')
    expect(board().lists[0].cards[1]).toBe(beta)
    expect(useBoardStore.getState().boards[1]).toBe(other)
    expect((await dueDateData.save('other', 'due-card', input)).success).toBe(false)
    expect((await dueDateData.remove('due', 'other-card')).success).toBe(false)
    expect((await dueDateData.save('missing', 'due-card', input)).success).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('invalid inputs leave state untouched; clearing or repeating a date waits for the contract response', async () => {
    const before = board()
    expect(await dueDateData.save('due', 'due-card', { ...input, date: '' })).toEqual({ success: false, error: DUE_DATE_ERROR })
    expect(board()).toBe(before)
    expect(await dueDateData.remove('due', 'due-card')).toEqual({ success: true })
    expect(card()).toMatchObject({ dueDate: null, dueDateUnsaved: false })
    expect(await dueDateData.save('due', 'due-card', input)).toEqual({ success: true })
    expect(await dueDateData.save('due', 'due-card', input)).toEqual({ success: true })
    expect(card()).toMatchObject({ dueDate: parseDueDate(input), dueDateUnsaved: false })
  })
  it.each(['Admin', 'Member', 'Observer', undefined, 'OWNER'] as const)('checks current project role %s on save and remove', async role => {
    useBoardStore.setState({ boards: [{ ...initial(), role: role as Board['role'] }] })
    const allowed = role === 'Admin' || role === 'Member'
    expect((await dueDateData.save('due', 'due-card', input)).success).toBe(allowed)
    expect((await dueDateData.remove('due', 'due-card')).success).toBe(allowed)
  })
  it('keeps acknowledged date through metadata refetch (not a server Card read after F5)', async () => {
    await dueDateData.save('due', 'due-card', input)
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: [{ id: 'due', workspaceId: 'synthetic', name: 'Reloaded', role: 'Member', description: '', createdAt: '2026-11-03T00:00:00Z' }] })
    await useBoardStore.getState().fetchBoards('synthetic')
    expect(card()).toMatchObject({ dueDate: parseDueDate(input), dueDateUnsaved: false, labelIds: ['bug'] })
  })
})

describe('due date on the real Card details shell', () => {
  it('validates, saves, edits, removes and synchronizes Modal/Kanban while keeping labels', async () => {
    render(<LiveBoard />)
    openEditor()
    await submit()
    expect(screen.getByRole('alert').textContent).toBe(DUE_DATE_ERROR)
    fill()
    await submit()
    expect(screen.getAllByText('30/12/2026 17:00')).toHaveLength(2)
    expect(screen.getAllByText('Bug', { exact: false })).toHaveLength(2)
    expect(screen.queryAllByText(DUE_DATE_UNSAVED)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Ngày hết hạn' }))
    fill('2026-12-31', '10:00')
    await submit()
    expect(screen.getAllByText('31/12/2026 10:00')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Ngày hết hạn' }))
    await submit('Xóa')
    expect(document.querySelectorAll('[data-due-date]')).toHaveLength(0)
    expect(document.querySelector('[data-card-overdue="true"]')).toBeNull()
    expect(screen.getAllByText('Bug', { exact: false })).toHaveLength(2)
  })
  it('cancel and close discard drafts; reopening starts from saved values', () => {
    render(<LiveBoard />)
    const untouched = board()
    openEditor(); fill()
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    expect(board()).toBe(untouched)
    fireEvent.click(screen.getByRole('button', { name: 'Ngày hết hạn' })); fill()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng cửa sổ' }))
    expect(board()).toBe(untouched)
    openEditor()
    expect((screen.getByLabelText('Ngày', { exact: true }) as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Giờ', { exact: true }) as HTMLInputElement).value).toBe('')
  })
  it('revoking permission removes the editor and leaves Observer view only', async () => {
    await dueDateData.save('due', 'due-card', input)
    render(<LiveBoard />); openEditor(); fill('2027-01-01', '12:00')
    act(() => useBoardStore.setState({ boards: [{ ...board(), role: 'Observer' }] }))
    expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ngày hết hạn' })).toBeNull()
    expect(within(screen.getByRole('dialog', { name: 'Chi tiết thẻ: Alpha' })).getByText('30/12/2026 17:00')).toBeTruthy()
  })
  it('uses a fixed clock before/at/after the deadline and clears warning when date is removed', async () => {
    vi.useFakeTimers()
    const deadline = Date.parse(parseDueDate(input)!)
    vi.setSystemTime(deadline - 1_000)
    await dueDateData.save('due', 'due-card', input)
    render(<LiveBoard />)
    expect(document.querySelector('[data-card-overdue="true"]')).toBeNull()
    act(() => vi.advanceTimersByTime(1_000))
    expect(document.querySelector('[data-card-overdue="true"]')).toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.getByText('· Quá hạn')).toBeTruthy()
    expect(document.querySelector('[data-card-overdue="true"]')).not.toBeNull()
    await act(async () => { await dueDateData.remove('due', 'due-card') })
    expect(screen.queryByText('· Quá hạn')).toBeNull()
  })
  it('recalculates overdue on DnD into and out of Done, keeping date/labels', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 0, 1))
    await dueDateData.save('due', 'due-card', input)
    render(<LiveBoard />)
    expect(document.querySelector('[data-card-overdue="true"]')).not.toBeNull()
    await act(async () => { await boardMoveController.move(intentAt(board(), 'due-card', 'done', 0)!) })
    expect(document.querySelector('[data-card-overdue="true"]')).toBeNull()
    await act(async () => { await boardMoveController.move(intentAt(board(), 'due-card', 'last', 0)!) })
    expect(document.querySelector('[data-card-overdue="true"]')).not.toBeNull()
    expect(card()).toMatchObject({ dueDate: parseDueDate(input), labelIds: ['bug'] })
  })
  it('recomputes stale server snapshots through time, rename and movement into Hoàn thành', async () => {
    vi.useFakeTimers()
    const deadline = Date.parse(parseDueDate(input)!)
    vi.setSystemTime(deadline - 1)
    // A transport DTO may carry yesterday's snapshot. It is not UI state.
    const serverCard = { ...initial().lists[0].cards[0], dueDate: parseDueDate(input), isOverdue: true }
    const current = initial()
    current.lists[0].cards[0] = serverCard
    current.lists[1].title = 'Hoàn thành'
    useBoardStore.setState({ boards: [current] })
    render(<LiveBoard />)
    expect(document.querySelector('[data-card-overdue="true"]')).toBeNull()
    act(() => vi.advanceTimersByTime(2))
    expect(document.querySelector('[data-card-overdue="true"]')).not.toBeNull()
    await act(async () => { await boardMoveController.move(intentAt(board(), 'due-card', 'done', 0)!) })
    expect(document.querySelector('[data-card-overdue="true"]')).toBeNull()
    act(() => useBoardStore.setState(state => ({ boards: state.boards.map(item => ({ ...item,
      lists: item.lists.map(list => list.id === 'done' ? { ...list, title: 'Review' } : list),
    })) })))
    expect(document.querySelector('[data-card-overdue="true"]')).not.toBeNull()
  })
})

describe('deadline lifecycle', () => {
  it('marks deadlines within 24 hours as upcoming, not those further away', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-30T00:00:00.000Z'))
    const soon = render(<DueDateBadge value="2026-12-30T23:00:00.000Z" overdue={false} />)
    expect(soon.container.querySelector('[data-due-status="upcoming"]')).not.toBeNull()
    soon.unmount()
    const later = render(<DueDateBadge value="2026-12-31T01:00:00.000Z" overdue={false} />)
    expect(later.container.querySelector('[data-due-status="normal"]')).not.toBeNull()
  })

  it('refreshes on tab visibility/window focus and cleans timers/listeners on unmount', () => {
    vi.useFakeTimers()
    const deadline = Date.parse(parseDueDate(input)!)
    vi.setSystemTime(deadline - 1_000)
    const removeDocument = vi.spyOn(document, 'removeEventListener')
    const removeWindow = vi.spyOn(window, 'removeEventListener')
    function Clock() { return <p>{useDueDate(parseDueDate(input), false) ? 'late' : 'early'}</p> }
    const view = render(<Clock />)
    const timers = vi.getTimerCount()
    vi.setSystemTime(deadline + 1)
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.getByText('late')).toBeTruthy()
    vi.setSystemTime(deadline - 100)
    fireEvent(window, new Event('focus'))
    expect(screen.getByText('early')).toBeTruthy()
    view.unmount()
    expect(vi.getTimerCount()).toBe(timers - 1)
    expect(removeDocument).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    expect(removeWindow).toHaveBeenCalledWith('focus', expect.any(Function))
  })
})
