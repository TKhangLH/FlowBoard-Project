// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import { mockApiRequest } from '../../../mock/mockApi'
import { assigneeApi } from '../assignees/assigneeApi'
import { labelApi } from '../labels/labelApi'
import { useBoardStore } from '../stores/useBoardStore'
import { useViewPreferenceStore } from '../stores/useViewPreferenceStore'
import { TableView } from './TableView'
import type { TableCard } from './tableApi'

vi.mock('./TablePreferences', () => ({ TablePreferences: () => null }))
vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const boardId = id(100)
function expectCardRequest(path: string, query: Record<string, string>) {
  const url = new URL(path, 'http://localhost')
  expect(url.pathname).toBe(`/api/boards/${boardId}/cards`)
  expect(Object.fromEntries(url.searchParams)).toEqual({ limit: '50', archived: 'false', ...query })
}
const member = (n: number, fullName: string) => ({ id: id(n), fullName, email: `${n}@example.test`, avatarUrl: null, initials: 'A', role: 'Member' })
const members = [member(201, 'Nguyễn Văn A'), member(202, 'Trần Thị B'), member(203, 'Thành viên chưa có thẻ')]
const originalBoards = useBoardStore.getState().boards
const card = (n: number): TableCard => ({ id: id(n), title: `Task ${n}`, listId: id(101), listTitle: 'Cần làm', position: 'a0', dueDate: null, assignees: [], labels: [] })
const page = (cards: TableCard[], nextOffset: number | null = null) => ({ data: { cards, nextOffset } })
const titles = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map(row => row.firstChild?.textContent)
function ensureFilterOpen() {
  const filterBtn = screen.getByRole('button', { name: /Bộ lọc/ })
  if (filterBtn.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(filterBtn)
  }
}
const select = (name: string, value: string) => {
  ensureFilterOpen()
  return fireEvent.change(screen.getByRole('combobox', { name: `Lọc ${name}` }), { target: { value } })
}
const sort = (name = 'Tiêu đề thẻ') => fireEvent.click(screen.getByRole('button', { name }))
function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<unknown>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
beforeEach(() => {
  useViewPreferenceStore.setState({ preferences: {} })
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-11T00:00:00Z'))
  useBoardStore.setState({ boards: [{ id: boardId, name: 'Synthetic Board', workspaceId: 'ws',
    labels: [{ id: id(301), name: 'Ưu tiên', color: 'red' }, { id: id(302), name: 'Nhãn chưa dùng', color: 'blue' }],
    lists: [{ id: id(101), title: 'Cần làm', cards: [
      { id: id(3), title: 'Task C', dueDate: '2026-12-31T00:00:00Z', assignees: [members[0]], labelIds: [id(301)] },
      { id: id(1), title: 'Task A', dueDate: '2026-12-29T00:00:00Z', assignees: [members[1]] },
      { id: id(4), title: 'Thẻ không người gán', dueDate: null },
    ] }, { id: id(102), title: 'Đang thực hiện', cards: [
      { id: id(2), title: 'Task B', dueDate: '2026-12-30T00:00:00Z', assignees: [members[0]] },
    ] }, { id: id(103), title: 'List trống', cards: [] }] }] })
  vi.spyOn(assigneeApi, 'members').mockResolvedValue(members)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useBoardStore.setState({ boards: originalBoards }); useViewPreferenceStore.setState({ preferences: {} }) })
function mockTransport() {
  return vi.spyOn(api, 'apiRequest').mockImplementation(async (path, init) => (await mockApiRequest(path, init ?? {})).json())
}
async function open() {
  render(<TableView boardId={boardId} />)
  await screen.findByText('Task C')
}
async function loadMembers() {
  ensureFilterOpen()
  fireEvent.focus(screen.getByRole('combobox', { name: 'Lọc Người được gán' }))
  await screen.findByRole('option', { name: members[2].fullName })
  expect(assigneeApi.members).toHaveBeenCalledWith(boardId)
}

describe('PBI-022 — synthetic API and FE mock server', () => {
  it('sorts due dates asc/desc, replaces with single title sort and restores Kanban without sort params', async () => {
    const request = mockTransport()
    await open()
    sort('Hạn chót')
    await waitFor(() => expect(titles()).toEqual(['Task A', 'Task B', 'Task C', 'Thẻ không người gán']))
    sort('Hạn chót')
    await waitFor(() => expect(titles()).toEqual(['Task C', 'Task B', 'Task A', 'Thẻ không người gán']))
    sort(); await waitFor(() => expect(titles()[0]).toBe('Task A'))
    sort(); await waitFor(() => expect(titles()).toEqual(['Thẻ không người gán', 'Task C', 'Task B', 'Task A']))
    expect(screen.getByRole('columnheader', { name: 'Hạn chót' }).getAttribute('aria-sort')).toBe('none')
    expectCardRequest(request.mock.calls.at(-1)![0], { offset: '0', sortBy: 'title', sortDirection: 'desc' })
    fireEvent.click(screen.getByRole('button', { name: 'Thứ tự Kanban' }))
    await waitFor(() => expect(titles()).toEqual(['Task C', 'Task A', 'Thẻ không người gán', 'Task B']))
    expectCardRequest(request.mock.calls.at(-1)![0], { offset: '0' })
  })

  it('combines Board member, List, label and date with AND; removes each chip independently', async () => {
    const request = mockTransport()
    await open(); await loadMembers()
    expect(screen.getByRole('option', { name: 'List trống' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Nhãn chưa dùng' })).toBeTruthy()
    select('Người được gán', id(201))
    await waitFor(() => expect(titles()).toEqual(['Task C', 'Task B']))
    select('List', id(101))
    await waitFor(() => expect(titles()).toEqual(['Task C']))
    select('Nhãn', id(301)); select('Hạn chót', 'upcoming')
    await waitFor(() => expectCardRequest(request.mock.calls.at(-1)![0], {
      offset: '0', listId: id(101), assigneeId: id(201), labelId: id(301), dueDateFilter: 'upcoming',
    }))
    await waitFor(() => expect(screen.queryByText('Đang tải thẻ…')).toBeNull())
    for (const name of ['List', 'Người được gán', 'Nhãn', 'Hạn chót']) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Gỡ bộ lọc ${name}:`) }))
      await waitFor(() => expect(screen.queryByText('Đang tải thẻ…')).toBeNull())
      ensureFilterOpen()
      expect((screen.getByRole('combobox', { name: `Lọc ${name}` }) as HTMLSelectElement).value).toBe('')
    }
    expect(titles()).toHaveLength(4)
    expectCardRequest(request.mock.calls.at(-1)![0], { offset: '0' })
  })

  it('uses a valid Board member with no matching cards for the BDD empty state', async () => {
    mockTransport(); await open(); await loadMembers()
    select('Người được gán', id(203))
    await screen.findByText('Không tìm thấy thẻ nào phù hợp với bộ lọc')
    expect(titles()).toEqual([])
    expect(screen.queryByText('Không có thẻ nào để hiển thị')).toBeNull()
  })

  it.each([
    ['Người được gán', 'unassigned', ['Thẻ không người gán']],
    ['Nhãn', 'unlabeled', ['Task A', 'Thẻ không người gán', 'Task B']],
    ['Nhãn', id(301), ['Task C']],
    ['Hạn chót', 'no_due_date', ['Thẻ không người gán']],
    ['Hạn chót', 'has_due_date', ['Task C', 'Task A', 'Task B']],
    ['Hạn chót', 'overdue', []],
    ['Hạn chót', 'upcoming', ['Task C', 'Task A', 'Task B']],
  ])('supports %s=%s', async (name, value, expected) => {
    mockTransport(); await open(); select(name, value)
    await waitFor(() => expect(titles()).toEqual(expected))
  })

  it('keeps equal due dates in the order returned by the API', async () => {
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(3), card(1), card(2)]))
    render(<TableView boardId={boardId} />); await screen.findByText('Task 3')
    sort('Hạn chót')
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Hạn chót' }).getAttribute('aria-sort')).toBe('ascending'))
    expect(titles()).toEqual(['Task 3', 'Task 1', 'Task 2'])
  })

  it('preserves rows and the last successful indicator on sort failure and retries offset zero', async () => {
    const pending = deferred()
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(3), card(1)], 77))
      .mockResolvedValueOnce(page([card(1), card(3)]))
      .mockReturnValueOnce(pending.promise).mockResolvedValueOnce(page([card(3), card(1)]))
    render(<TableView boardId={boardId} />); await screen.findByText('Task 3')
    sort(); await waitFor(() => expect(titles()).toEqual(['Task 1', 'Task 3']))
    sort()
    expect(screen.getByRole('columnheader', { name: 'Tên thẻ' }).getAttribute('aria-sort')).toBe('ascending')
    await act(async () => pending.reject(new Error('500')))
    expect(screen.getByRole('alert').textContent).toBe('Đã xảy ra lỗi trong quá trình sắp xếp. Vui lòng thử lại sau.')
    expect(titles()).toEqual(['Task 1', 'Task 3'])
    expect(screen.getByRole('columnheader', { name: 'Tên thẻ' }).getAttribute('aria-sort')).toBe('ascending')
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(titles()).toEqual(['Task 3', 'Task 1']))
    expectCardRequest(request.mock.calls.at(-1)![0], { offset: '0', sortBy: 'title', sortDirection: 'desc' })
  })

  it('starts changed sort/filter at zero, paginates with nextOffset and the same query, and replaces old rows', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)], 73))
      .mockResolvedValueOnce(page([card(2)], 91)).mockResolvedValueOnce(page([card(3)], 47))
      .mockResolvedValueOnce(page([card(4)], 88)).mockResolvedValueOnce(page([card(5)]))
      .mockResolvedValueOnce(page([card(6)]))
    render(<TableView boardId={boardId} />); await screen.findByText('Task 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' })); await screen.findByText('Task 2')
    sort(); await screen.findByText('Task 3')
    expect(titles()).toEqual(['Task 3'])
    select('List', id(101)); await screen.findByText('Task 4')
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' })); await screen.findByText('Task 5')
    expect(titles()).toEqual(['Task 4', 'Task 5'])
    fireEvent.click(screen.getByRole('button', { name: /^Gỡ bộ lọc List:/ }))
    await screen.findByText('Task 6')
    expect(titles()).toEqual(['Task 6'])
    const queries: Record<string, string>[] = [
      { offset: '73' },
      { offset: '0', sortBy: 'title', sortDirection: 'asc' },
      { offset: '0', listId: id(101), sortBy: 'title', sortDirection: 'asc' },
      { offset: '88', listId: id(101), sortBy: 'title', sortDirection: 'asc' },
      { offset: '0', sortBy: 'title', sortDirection: 'asc' },
    ]
    expect(request.mock.calls.slice(1)).toHaveLength(queries.length)
    request.mock.calls.slice(1).forEach(([path], index) => expectCardRequest(path, queries[index]))
  })

  it.each(['resolve', 'reject'] as const)('ignores stale page and stale sort %s after a newer filter', async outcome => {
    const oldPage = deferred(), oldSort = deferred(), newest = deferred()
    vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)], 73)).mockReturnValueOnce(oldPage.promise)
      .mockReturnValueOnce(oldSort.promise).mockReturnValueOnce(newest.promise)
    render(<TableView boardId={boardId} />); await screen.findByText('Task 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    sort(); select('List', id(101))
    await act(async () => newest.resolve(page([card(4)])))
    await act(async () => {
      if (outcome === 'resolve') { oldSort.resolve(page([card(3)], 99)); oldPage.resolve(page([card(2)], 101)) }
      else { oldSort.reject(new Error('late')); oldPage.reject(new Error('late')) }
    })
    expect(titles()).toEqual(['Task 4'])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Tải thêm' })).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Tên thẻ' }).getAttribute('aria-sort')).toBe('ascending')
  })

  it('reports unavailable sources and retries a failed Board member request', async () => {
    useBoardStore.setState({ boards: [] })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([]))
    vi.mocked(assigneeApi.members).mockRejectedValueOnce(new Error('403')).mockResolvedValueOnce(members)
    render(<TableView boardId={boardId} />)
    expect(screen.getByText('Chưa có nguồn danh sách List của Board.')).toBeTruthy()
    expect(screen.getByText(/chưa có API danh sách nhãn Board đầy đủ/)).toBeTruthy()
    ensureFilterOpen()
    fireEvent.focus(screen.getByRole('combobox', { name: 'Lọc Người được gán' }))
    await screen.findByRole('button', { name: 'Tải lại thành viên' })
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại thành viên' }))
    await screen.findByRole('option', { name: members[2].fullName })
  })

  it('keeps the unsorted indicator and rows when the first sort fails', async () => {
    vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(3), card(1)]))
      .mockRejectedValueOnce(new Error('500'))
    render(<TableView boardId={boardId} />); await screen.findByText('Task 3')
    sort('Hạn chót'); await screen.findByRole('alert')
    expect(titles()).toEqual(['Task 3', 'Task 1'])
    expect(screen.getByRole('columnheader', { name: 'Hạn chót' }).getAttribute('aria-sort')).toBe('none')
  })

  it('never offers local aliases as real API UUID filters and reports unavailable options', async () => {
    useBoardStore.setState({ boards: [{ id: boardId, name: 'Synthetic Board', workspaceId: 'ws',
      labels: [{ id: 'label-local', name: 'Nhãn cục bộ', color: 'red' }], labelsUnsaved: true,
      lists: [{ id: 'list-local', title: 'List cục bộ', cards: [] }] }] })
    vi.mocked(assigneeApi.members).mockResolvedValue([{ ...members[0], id: 'member-local' }])
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([]))
    render(<TableView boardId={boardId} />)
    ensureFilterOpen()
    fireEvent.focus(screen.getByRole('combobox', { name: 'Lọc Người được gán' }))
    await screen.findByText('Một số thành viên chưa có UUID hợp lệ để lọc trên máy chủ.')
    expect(screen.queryByRole('option', { name: 'Nhãn cục bộ' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'List cục bộ' })).toBeNull()
    expect(screen.queryByRole('option', { name: members[0].fullName })).toBeNull()
    expect(screen.getByText('Một số List chưa có UUID hợp lệ để lọc trên máy chủ.')).toBeTruthy()
  })

  it('loads real labels from API and clears the local warning banner', async () => {
    const validLabelId = id(99)
    useBoardStore.setState({ boards: [{ id: boardId, name: 'Synthetic Board', workspaceId: 'ws',
      lists: [{ id: id(10), title: 'List 1', cards: [] }] }] })
    vi.spyOn(labelApi, 'boardLabels').mockResolvedValue([{ id: validLabelId, name: 'Backend Label', color: 'blue' }])
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([]))
    render(<TableView boardId={boardId} />)
    ensureFilterOpen()
    fireEvent.focus(screen.getByRole('combobox', { name: 'Lọc Nhãn' }))
    await screen.findByRole('option', { name: 'Backend Label' })
    expect(screen.queryByText(/Nhãn hiện chỉ có nguồn cục bộ/)).toBeNull()
  })
})
