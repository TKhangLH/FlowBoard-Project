// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BoardViews } from './BoardViews'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import { AssigneeAvatars } from '../assignees/AssigneeAvatars'
import * as tableApi from './tableApi'
import * as dataMode from '../../../dataMode'

const mockBoard: Board = {
  id: 'board-123',
  name: 'Test Board',
  workspaceId: 'ws-1',
  role: 'Member',
  lists: [],
}

const savedShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const savedClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  if (savedShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', savedShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (savedClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', savedClose)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

beforeEach(() => {
  vi.spyOn(tableApi, 'getTableCards').mockResolvedValue({ cards: [], nextOffset: null })
})

function BoardAssigneePreview() {
  const card = useBoardStore(state => state.boards.find(board => board.id === 'board-avatar-sync')?.lists[0]?.cards[0])
  return <AssigneeAvatars members={card?.assignees} className="" />
}

describe('BoardViews (View Switcher Framework)', () => {
  it('renders all four view tabs and defaults to Kanban view', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(
      <BoardViews boardId="board-123">
        <div data-testid="kanban-content">Nội dung Kanban</div>
      </BoardViews>,
    )

    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Bảng',
      'Bảng dữ liệu',
      'Danh sách',
      'Lịch',
    ])

    const kanbanTab = screen.getByRole('tab', { name: 'Bảng' })
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')
    expect(kanbanTab.getAttribute('tabindex')).toBe('0')

    const tableTab = screen.getByRole('tab', { name: 'Bảng dữ liệu' })
    expect(tableTab.getAttribute('aria-selected')).toBe('false')
    expect(tableTab.getAttribute('tabindex')).toBe('-1')

    expect(screen.getByTestId('kanban-content')).toBeDefined()
  })

  it('switches between tabs on click and renders the respective panel', async () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(
      <BoardViews boardId="board-123">
        <div data-testid="kanban-content">Nội dung Kanban</div>
      </BoardViews>,
    )

    // Switch to List View
    const listTab = screen.getByRole('tab', { name: 'Danh sách' })
    fireEvent.click(listTab)
    expect(listTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByTestId('kanban-content')).toBeNull()
    expect(screen.getByRole('region', { name: /Chế độ xem Danh sách/i })).toBeDefined()

    // Switch to Calendar View
    const calendarTab = screen.getByRole('tab', { name: 'Lịch' })
    await act(async () => {
      fireEvent.click(calendarTab)
      await import('../calendar/CalendarView')
    })
    expect(calendarTab.getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByRole('region', { name: 'Chế độ xem Lịch' })).toBeDefined()

    // Switch back to Kanban
    const kanbanTab = screen.getByRole('tab', { name: 'Bảng' })
    fireEvent.click(kanbanTab)
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('kanban-content')).toBeDefined()
  })

  it('navigates through tabs with keyboard Arrow keys, Home and End', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(
      <BoardViews boardId="board-123">
        <div data-testid="kanban-content">Nội dung Kanban</div>
      </BoardViews>,
    )

    const kanbanTab = screen.getByRole('tab', { name: 'Bảng' })
    const tableTab = screen.getByRole('tab', { name: 'Bảng dữ liệu' })
    const listTab = screen.getByRole('tab', { name: 'Danh sách' })
    const calendarTab = screen.getByRole('tab', { name: 'Lịch' })

    // ArrowRight: Kanban -> Table View
    fireEvent.keyDown(kanbanTab, { key: 'ArrowRight' })
    expect(tableTab.getAttribute('aria-selected')).toBe('true')

    // ArrowRight: Table View -> List View
    fireEvent.keyDown(tableTab, { key: 'ArrowRight' })
    expect(listTab.getAttribute('aria-selected')).toBe('true')

    // End: List View -> Calendar View
    fireEvent.keyDown(listTab, { key: 'End' })
    expect(calendarTab.getAttribute('aria-selected')).toBe('true')

    // ArrowRight wraps around: Calendar View -> Kanban
    fireEvent.keyDown(calendarTab, { key: 'ArrowRight' })
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')

    // ArrowLeft wraps around: Kanban -> Calendar View
    fireEvent.keyDown(kanbanTab, { key: 'ArrowLeft' })
    expect(calendarTab.getAttribute('aria-selected')).toBe('true')

    // Home: Calendar View -> Kanban
    fireEvent.keyDown(calendarTab, { key: 'Home' })
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')
  })

  it('hydrates existing card assignee avatars from paginated card data', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const card = {
      id: 'card-1',
      title: 'Task',
      assignees: [{ id: 'member-1', fullName: 'Test User', email: 'test@example.test', avatarUrl: null, initials: 'TU' }],
    }
    useBoardStore.setState({ boards: [{ ...mockBoard, id: 'board-avatar-sync', lists: [{ id: 'list-1', title: 'Todo', cards: [card] }] }] })
    vi.mocked(tableApi.getTableCards)
      .mockResolvedValueOnce({ cards: [], nextOffset: 50 })
      .mockResolvedValueOnce({
      cards: [{
        id: 'card-1', title: 'Task', listId: 'list-1', listTitle: 'Todo', position: 'a0', dueDate: null,
        assignees: [{ userId: 'member-1', fullName: 'Test User', avatarUrl: 'data:image/png;base64,Zm9v' }], labels: [],
      }],
      nextOffset: null,
      })

    render(<BoardViews boardId="board-avatar-sync"><BoardAssigneePreview /></BoardViews>)

    await waitFor(() => {
      expect(useBoardStore.getState().boards[0].lists[0].cards[0].assignees?.[0].avatarUrl)
        .toBe('data:image/png;base64,Zm9v')
    })
    expect(screen.getByRole('img', { name: 'Test User' }).querySelector('img')?.getAttribute('src'))
      .toBe('data:image/png;base64,Zm9v')
    expect(tableApi.getTableCards).toHaveBeenNthCalledWith(1, 'board-avatar-sync', 0)
    expect(tableApi.getTableCards).toHaveBeenNthCalledWith(2, 'board-avatar-sync', 50)
  })
})

it.each(['Bảng dữ liệu', 'Danh sách', 'Lịch'])('creates a shared board card from %s', async tab => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
  const board = { ...mockBoard, id: 'editable-view-board', lists: [{ id: 'target-list', title: 'Đang làm', cards: [] }] }
  useBoardStore.setState({ boards: [board] })
  render(<BoardViews boardId={board.id}><div /></BoardViews>)
  fireEvent.click(screen.getByRole('tab', { name: tab }))
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thẻ' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Thêm thẻ' }))
  fireEvent.change(dialog.getByLabelText('Tiêu đề thẻ'), { target: { value: 'Thẻ từ chế độ xem' } })
  const deadline = dialog.queryByLabelText('Hạn chót')
  if (deadline) fireEvent.change(deadline, { target: { value: '2027-02-01T10:00' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Thêm thẻ' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Thêm thẻ' })).toBeNull())
  const card = useBoardStore.getState().getBoardById(board.id)?.lists[0].cards[0]
  expect(card?.title).toBe('Thẻ từ chế độ xem')
  expect(card?.dueDate).toBe(tab === 'Lịch' ? new Date(2027, 1, 1, 10).toISOString() : undefined)
});
