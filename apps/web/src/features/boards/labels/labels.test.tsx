// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import type { Board, BoardLabel } from '../types/board.types'
import { KanbanBoard } from '../components/KanbanBoard'
import { labelData, labelsForCard, LABELS_UNSAVED } from './labelData'
import { intentAt } from '../dnd/model'
import { boardMoveController } from '../dnd/storePort'
import { CardLabels } from './CardLabels'
import { syncBoardLabels } from './labelApi'
import * as api from '../../../api'
import * as dataMode from '../../../dataMode'

const initial = (id = 'labels', role: Board['role'] = 'Member'): Board => ({
  id, role, name: id, workspaceId: 'synthetic',
  lists: [{ id: `${id}-todo`, title: 'Todo', cards: [{ id: `${id}-card`, title: 'Alpha' }] }, { id: `${id}-empty`, title: 'Empty', cards: [] }],
})
const board = () => useBoardStore.getState().boards[0]
const card = () => board().lists.flatMap(list => list.cards)[0]
const label = () => board().labels![0]
function LiveBoard() {
  const current = useBoardStore(state => state.boards[0])
  return <KanbanBoard board={current} onBack={() => {}} />
}
function LiveCardLabels() {
  const current = useBoardStore(state => state.boards[0])
  const currentCard = current.lists[0].cards[0]
  return <CardLabels board={current} card={currentCard} />
}
function openCard(title: string) {
  const cardElement = screen.getByText(title).closest('li')
  if (!cardElement) throw new Error(`Không tìm thấy bề mặt thẻ ${title}.`)
  fireEvent.click(cardElement)
}
beforeEach(() => {
  // jsdom lacks native dialog; real focus trap/Escape are verified by Playwright.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false } })
  useBoardStore.setState({ boards: [initial(), initial('other')] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('local Labels data boundary', () => {
  it.each(['Admin', 'Member'] as const)('replaces cached labels with the shared server catalog for %s', async role => {
    const assignedId = 'server-label-123'
    useBoardStore.setState({ boards: [{ ...initial('labels', role), labels: [
      { id: 'bug', name: 'Bug', color: 'red' },
      { id: 'feature', name: 'Feature', color: 'green' },
      { id: 'urgent', name: 'Urgent', color: 'purple' },
      { id: 'design', name: 'Design', color: 'blue' },
    ], lists: [{ id: 'todo', title: 'Todo', cards: [{ id: 'card-1', title: 'Task', labelIds: [assignedId] }] }] }] })
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: [
      { id: assignedId, boardId: 'labels', name: '123', color: 'red' },
      { id: 'feature', boardId: 'labels', name: 'Feature', color: 'green' },
    ] })
    await act(async () => { await syncBoardLabels('labels') })
    expect(board().labels).toHaveLength(2)
    expect(labelsForCard(board(), card())).toContainEqual({ id: assignedId, name: '123', color: 'red' })
  })

  it('trims names, rejects blank/unknown color, permits duplicate names and controlled colors', () => {
    for (const name of ['', '   ', '\t\n']) expect(labelData.save('labels', { name, color: 'red' }).success).toBe(false)
    expect(labelData.save('labels', { name: 'Bug', color: '#fff' }).success).toBe(false)
    expect(board().labelsUnsaved).toBeUndefined()
    expect(labelData.save('labels', { name: '  Bug  ', color: 'red' }).success).toBe(true)
    expect(label().name).toBe('Bug')
    labelData.save('labels', { name: 'Bug', color: 'green' })
    expect(board().labels).toHaveLength(2)
  })
  it('assigns distinct IDs once, updates all Card displays by ID, removes references only in its Board', () => {
    labelData.save('labels', { name: 'Feature', color: 'green' })
    const first = label().id
    labelData.save('labels', { name: 'Urgent', color: 'red' })
    const second = board().labels![1].id
    useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id === 'labels' ? {
      ...item, lists: item.lists.map((list, index) => index === 1 ? { ...list, cards: [{ id: 'second-card', title: 'Beta' }] } : list),
    } : item) }))
    labelData.assign('labels', 'second-card', first, true)
    for (const id of [first, second, first]) labelData.assign('labels', card().id, id, true)
    expect(card().labelIds).toEqual([first, second])
    labelData.save('labels', { name: 'Lỗi', color: 'orange' }, first)
    expect(labelsForCard(board(), card())[0]).toMatchObject({ name: 'Lỗi', color: 'orange' })
    expect(labelsForCard(board(), board().lists[1].cards[0])[0]).toMatchObject({ name: 'Lỗi', color: 'orange' })
    const otherBefore = useBoardStore.getState().boards[1]
    expect(labelData.assign('other', 'other-card', first, true).success).toBe(false)
    expect(labelData.save('other', { name: 'Foreign', color: 'blue' }, first).success).toBe(false)
    expect(labelData.remove('other', first).success).toBe(false)
    labelData.assign('labels', card().id, second, false)
    labelData.remove('labels', first)
    expect(card().labelIds).toEqual([])
    expect(board().lists[1].cards[0].labelIds).toEqual([])
    expect(useBoardStore.getState().boards[1]).toBe(otherBefore)
  })
  it('retains local labels, assignments and unsaved status on the existing Board metadata refetch', async () => {
    labelData.save('labels', { name: 'Bug', color: 'red' })
    labelData.assign('labels', card().id, label().id, true)
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: [{ id: 'labels', workspaceId: 'synthetic', name: 'Reloaded', role: 'Observer', description: '', createdAt: '2026-11-03T00:00:00Z' }] })
    await useBoardStore.getState().fetchBoards('synthetic')
    expect(board().role).toBe('Observer')
    expect(board().labelsUnsaved).toBe(true)
    expect(labelsForCard(board(), card())[0].name).toBe('Bug')
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0][0]).toBe('/api/workspaces/synthetic/boards')
  })
  it.each(['Admin', 'Member', 'Observer', undefined, 'OWNER'] as const)('enforces live project permission for %s and direct calls', role => {
    labelData.save('labels', { name: 'Bug', color: 'red' })
    const id = label().id
    useBoardStore.setState({ boards: [{ ...board(), role: role as Board['role'] }] })
    const allowed = role === 'Admin' || role === 'Member'
    expect(labelData.assign('labels', card().id, id, true).success).toBe(allowed)
    expect(labelData.save('labels', { name: 'Edited', color: 'blue' }, id).success).toBe(allowed)
    expect(labelData.remove('labels', id).success).toBe(allowed)
  })
})

describe('Labels UI on the existing Board', () => {
  it.each(['Admin', 'Member'] as const)('renders a newly assigned server label on Board open for %s', async role => {
    const assignedId = 'server-label-123'
    const serverLabels: (BoardLabel & { boardId: string })[] = [
      { id: 'bug', boardId: 'labels', name: 'Bug', color: 'red' },
      { id: 'feature', boardId: 'labels', name: 'Feature', color: 'green' },
      { id: 'urgent', boardId: 'labels', name: 'Urgent', color: 'purple' },
      { id: 'design', boardId: 'labels', name: 'Design', color: 'blue' },
      { id: assignedId, boardId: 'labels', name: '123', color: 'red' },
    ]
    const stale = initial('labels', role)
    useBoardStore.setState({ boards: [{ ...stale, labels: serverLabels.slice(0, 4), lists: [
      { ...stale.lists[0], cards: [{ ...stale.lists[0].cards[0], labelIds: [assignedId] }] },
      stale.lists[1],
    ] }] })
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.spyOn(useArchiveStore.getState(), 'refresh').mockResolvedValue(undefined)
    vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: serverLabels })

    render(<LiveBoard />)

    expect(await screen.findByText('123')).toBeTruthy()
    expect(board().labels).toHaveLength(5)
    expect(screen.getByRole('button', { name: /Quản lý nhãn/ }).textContent).toContain('5')
  })

  it('loads the complete persisted label list when opening Label Manager', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: [
      { id: 'bug', boardId: 'labels', name: 'Bug', color: 'red' },
      { id: 'feature', boardId: 'labels', name: 'Feature', color: 'green' },
      { id: 'urgent', boardId: 'labels', name: 'Urgent', color: 'purple' },
      { id: 'design', boardId: 'labels', name: 'Design', color: 'blue' },
      { id: '123', boardId: 'labels', name: '123', color: 'red' },
    ] })
    render(<LiveBoard />)
    fireEvent.click(screen.getByRole('button', { name: /Quản lý nhãn/ }))
    const list = await screen.findByRole('list', { name: 'Nhãn của Board' })
    await within(list).findByText('Bug')
    for (const name of ['Bug', 'Feature', 'Urgent', 'Design', '123']) {
      expect(within(list).getByText(name)).toBeTruthy()
    }
    expect(board().labels).toHaveLength(5)
    expect(request).toHaveBeenCalledWith('/api/boards/labels/labels', { method: 'GET' }, expect.any(Object))
  })

  it('optimistically assigns a label and rolls back when the existing API fails', async () => {
    labelData.save('labels', { name: 'Bug', color: 'red' })
    const labelId = label().id
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.spyOn(api, 'apiRequest').mockRejectedValueOnce(new Error('Không thể kết nối'))
    render(<LiveCardLabels />)
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhãn' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bug' }))
    expect(card().labelIds).toEqual([labelId])
    await screen.findByText('Không thể kết nối')
    expect(card().labelIds).toBeUndefined()
  })

  it('creates a new label using the existing Labels API', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValue({
      data: { id: 'server-label', boardId: 'labels', name: 'Urgent', color: 'orange' },
    })
    render(<LiveCardLabels />)
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhãn' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhãn mới' }))
    fireEvent.change(screen.getByLabelText('Tên nhãn'), { target: { value: 'Urgent' } })
    fireEvent.change(screen.getByLabelText('Màu nhãn'), { target: { value: 'orange' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tạo' }))
    await screen.findByText('Urgent')
    expect(board().labels).toContainEqual({ id: 'server-label', name: 'Urgent', color: 'orange' })
    expect(request).toHaveBeenCalledWith(
      '/api/boards/labels/labels',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Urgent', color: 'orange' }) }),
      expect.any(Object),
    )
  })

  it('creates/edits with validation; cancelling form and delete preserves the exact Board', () => {
    render(<LiveBoard />)
    fireEvent.click(screen.getByRole('button', { name: /Quản lý nhãn/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhãn mới' }))
    const untouched = board()
    fireEvent.change(screen.getByLabelText('Tên nhãn'), { target: { value: 'Discard new label' } })
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    expect(board()).toBe(untouched)
    expect(board().labelsUnsaved).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhãn mới' }))
    fireEvent.change(screen.getByLabelText('Tên nhãn'), { target: { value: '  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nhãn' }))
    expect(screen.getByRole('alert').textContent).toContain('không được để trống')
    fireEvent.change(screen.getByLabelText('Tên nhãn'), { target: { value: ' Bug ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nhãn' }))
    const saved = board()
    expect(label()).toMatchObject({ name: 'Bug', color: 'red' })
    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa nhãn Bug' }))
    fireEvent.change(screen.getByLabelText('Tên nhãn'), { target: { value: 'Discard' } })
    fireEvent.change(screen.getByLabelText('Màu nhãn'), { target: { value: 'orange' } })
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    expect(board()).toBe(saved)
    fireEvent.click(screen.getByRole('button', { name: 'Xóa nhãn Bug' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    expect(board()).toBe(saved)
    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa nhãn Bug' }))
    fireEvent.change(screen.getByLabelText('Tên nhãn'), { target: { value: 'Lỗi' } })
    fireEvent.change(screen.getByLabelText('Màu nhãn'), { target: { value: 'orange' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nhãn' }))
    expect(label()).toMatchObject({ name: 'Lỗi', color: 'orange' })
    fireEvent.click(screen.getByRole('button', { name: 'Xóa nhãn Lỗi' }))
    const confirmation = screen.getByRole('group', { name: 'Xác nhận xóa nhãn' })
    expect(within(confirmation).getByText(/Xóa nhãn “Lỗi”/)).toBeTruthy()
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Xóa nhãn' }))
    expect(board().labels).toEqual([])
  })
  it('keeps Kanban/Modal in sync for multiple labels, edit, removal and deletion without network calls', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    labelData.save('labels', { name: 'Feature', color: 'green' })
    labelData.save('labels', { name: 'Urgent', color: 'red' })
    render(<LiveBoard />)
    openCard('Alpha')
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm nhãn' }))
    for (const name of ['Feature', 'Urgent']) fireEvent.click(within(dialog).getByRole('checkbox', { name }))
    expect(card().labelIds).toHaveLength(2)
    expect(document.querySelectorAll(`[data-label-id="${label().id}"][data-label-color="green"]`)).toHaveLength(2)
    act(() => { labelData.save('labels', { name: 'Updated', color: 'blue' }, label().id) })
    expect(document.querySelectorAll(`[data-label-id="${label().id}"][data-label-color="blue"]`)).toHaveLength(2)
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Urgent' }))
    expect(card().labelIds).toHaveLength(1)
    act(() => { labelData.remove('labels', label().id) })
    expect(card().labelIds).toEqual([])
    expect(screen.getAllByText(LABELS_UNSAVED)).toHaveLength(2)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('Observer can view existing labels but cannot edit; revocation closes write surfaces', () => {
    labelData.save('labels', { name: 'Bug', color: 'red' })
    labelData.assign('labels', card().id, label().id, true)
    render(<LiveBoard />)
    openCard('Alpha')
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhãn' }))
    act(() => useBoardStore.setState({ boards: [{ ...board(), role: 'Observer' }] }))
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Gỡ nhãn Bug' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Thêm nhãn' })).toBeNull()
    expect(within(screen.getByRole('dialog')).getByText('Bug', { exact: false })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng cửa sổ' }))
    fireEvent.click(screen.getByRole('button', { name: /Quản lý nhãn/ }))
    expect(screen.queryByRole('button', { name: 'Tạo nhãn mới' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Chỉnh sửa nhãn Bug' })).toBeNull()
  })
  it('Board change resets the Modal and never renders foreign label IDs', () => {
    labelData.save('labels', { name: 'Private', color: 'red' })
    const foreign = label().id
    render(<LiveBoard />)
    openCard('Alpha')
    act(() => useBoardStore.setState({ boards: [{ ...initial('other'), lists: [{ id: 'other-list', title: 'Other', cards: [{ id: 'other-card', title: 'Beta', labelIds: [foreign] }] }] }] }))
    expect(screen.queryByRole('dialog')).toBeNull()
    openCard('Beta')
    expect(screen.queryByText('Private')).toBeNull()
  })
  it('preserves labels on DnD; nested Card controls do not open the Modal', async () => {
    labelData.save('labels', { name: 'Bug', color: 'red' })
    labelData.assign('labels', card().id, label().id, true)
    render(<LiveBoard />)
    await act(async () => { await boardMoveController.move(intentAt(board(), card().id, 'labels-empty', 0)!) })
    expect(board().lists[1].cards[0].labelIds).toEqual([label().id])
    const surface = document.querySelector('[data-card-id]')!
    const input = document.createElement('input')
    surface.append(input)
    fireEvent.click(input)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
