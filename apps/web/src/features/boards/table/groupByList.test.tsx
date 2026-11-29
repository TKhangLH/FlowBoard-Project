// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import * as dataMode from '../../../dataMode'
import { useBoardStore } from '../stores/useBoardStore'
import { useViewPreferenceStore } from '../stores/useViewPreferenceStore'
import { ListView } from '../list/ListView'
import { TableView } from './TableView'
import type { TableCard } from './tableApi'

vi.mock('./TablePreferences', () => ({ TablePreferences: ({ onChange }: { onChange: (value: string[]) => void }) =>
  <button onClick={() => onChange(['assignees', 'dueDate'])}>Ẩn hai cột</button> }))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const card = (n: number, listId = id(100)): TableCard => ({
  id: id(n), title: `Thẻ ${n}`, listId, listTitle: 'Tên từ API', position: 'a0', dueDate: null, assignees: [], labels: [],
})
const page = (cards: TableCard[], nextOffset: number | null = null) => ({ data: { cards, nextOffset } })
const initial = useBoardStore.getState()
function group() { fireEvent.change(screen.getByRole('combobox', { name: 'Nhóm theo' }), { target: { value: 'list' } }) }
function flat() { fireEvent.change(screen.getByRole('combobox', { name: 'Nhóm theo' }), { target: { value: '' } }) }
function selectFilter(name: string, value: string) {
  const filterBtn = screen.getByRole('button', { name: /Bộ lọc/ })
  if (filterBtn.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(filterBtn)
  }
  return fireEvent.change(screen.getByRole('combobox', { name: `Lọc ${name}` }), { target: { value } })
}
function pending() {
  let resolve!: (value: unknown) => void
  const promise = new Promise<unknown>(res => { resolve = res })
  return { promise, resolve }
}
beforeEach(() => {
  useViewPreferenceStore.setState({ preferences: {} })
  useBoardStore.setState({ boards: [{ id: 'board', name: 'FlowBoard', workspaceId: 'ws', lists: [
    { id: id(100), title: 'Cần làm', cards: [{ id: id(1), title: 'Thẻ 1' }] },
    { id: id(101), title: 'Đang thực hiện', cards: [] },
  ] }], isLoading: false, errorMessage: null })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useBoardStore.setState(initial); useViewPreferenceStore.setState({ preferences: {} }) })

describe('PBI-025 grouping (synthetic catalog and mocked API)', () => {
  it('BDD Table: defaults flat, groups by Board order and ID, preserves API order and duplicate List names', async () => {
    const board = useBoardStore.getState().boards[0]
    useBoardStore.setState({ boards: [{ ...board, lists: board.lists.map(list => ({ ...list, title: 'Trùng tên' })) }] })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(2, id(101)), card(3), card(1)]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1')
    expect(screen.queryByRole('button', { name: 'Thu gọn danh sách Trùng tên' })).toBeNull()
    group()
    await screen.findAllByRole('button', { name: 'Thu gọn danh sách Trùng tên' })
    const groups = screen.getAllByRole('rowgroup', { name: 'Nhóm danh sách Trùng tên' })
    expect(groups).toHaveLength(2)
    expect(within(groups[0]).getAllByText(/^Thẻ /).map(node => node.textContent)).toEqual(['Thẻ 3', 'Thẻ 1'])
    expect(within(groups[1]).getByText('Thẻ 2')).toBeTruthy()
    flat()
    await waitFor(() => expect(screen.queryByRole('button', { name: /Thu gọn danh sách/ })).toBeNull())
  })

  it('BDD Board without Lists: only a confirmed catalog produces the exact empty message', async () => {
    useBoardStore.setState({ boards: [{ ...useBoardStore.getState().boards[0], lists: [] }] })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([]))
    render(<TableView boardId="board" />)
    await screen.findByText('Không có thẻ nào để hiển thị')
    group()
    expect(await screen.findByText('Board này chưa có danh sách nào để gom nhóm')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Thu gọn danh sách/ })).toBeNull()
  })

  it('BDD empty List: keeps its header and shows Không có thẻ after the unfiltered last page', async () => {
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1)]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group()
    const empty = await screen.findByRole('rowgroup', { name: 'Nhóm danh sách Đang thực hiện' })
    expect(within(empty).getByText('Không có thẻ')).toBeTruthy()
    expect(within(empty).getByRole('button').getAttribute('aria-expanded')).toBe('true')
  })

  it('merges a group across two pages, keeps collapse independent and uses nextOffset', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)]))
      .mockResolvedValueOnce(page([card(1)], 73)).mockResolvedValueOnce(page([card(2)]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('button', { name: 'Thu gọn danh sách Cần làm' })
    expect(screen.queryByText('Không có thẻ')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn danh sách Cần làm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tải thêm' })).toBeNull())
    const pageUrl = new URL(request.mock.calls[2][0], 'http://localhost')
    expect(pageUrl.pathname).toBe('/api/boards/board/cards')
    expect(Object.fromEntries(pageUrl.searchParams)).toEqual({ limit: '50', offset: '73', archived: 'false', groupBy: 'list' })
    expect(screen.getAllByRole('button', { name: 'Mở rộng danh sách Cần làm' })).toHaveLength(1)
    expect(screen.queryByText('Thẻ 2')).toBeNull()
    expect(screen.getByRole('button', { name: 'Thu gọn danh sách Đang thực hiện' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mở rộng danh sách Cần làm' }))
    expect(screen.getAllByText(/^Thẻ /).map(node => node.textContent)).toEqual(['Thẻ 1', 'Thẻ 2'])
  })

  it('keeps Sort/Filter on group toggles, filter changes and pagination; resets offset to zero', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1)], 83))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tiêu đề thẻ' }))
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Tên thẻ' }).getAttribute('aria-sort')).toBe('ascending'))
    selectFilter('Hạn chót', 'overdue')
    group()
    await screen.findByRole('button', { name: 'Thu gọn danh sách Cần làm' })
    selectFilter('Hạn chót', 'upcoming')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tải thêm' }).hasAttribute('disabled')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await waitFor(() => expect(request).toHaveBeenCalledTimes(6))
    const more = new URL(String(request.mock.calls[5][0]), 'http://test').searchParams
    expect(Object.fromEntries(more)).toMatchObject({ offset: '83', groupBy: 'list', sortBy: 'title', sortDirection: 'asc', dueDateFilter: 'upcoming' })
    flat()
    await waitFor(() => expect(request).toHaveBeenCalledTimes(7))
    const last = new URL(String(request.mock.calls[6][0]), 'http://test').searchParams
    expect(last.has('groupBy')).toBe(false)
    expect(Object.fromEntries(last)).toMatchObject({ offset: '0', sortBy: 'title', dueDateFilter: 'upcoming' })
  })

  it('distinguishes filtered-out groups from empty Lists and keeps hidden columns', async () => {
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1)]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1')
    selectFilter('Hạn chót', 'overdue')
    group()
    await screen.findByText('Không có thẻ phù hợp với bộ lọc')
    expect(screen.queryByText('Không có thẻ')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn hai cột' }))
    expect(screen.getAllByRole('columnheader')).toHaveLength(3)
    expect(screen.getAllByRole('rowheader')[0].getAttribute('colspan')).toBe('3')
  })

  it('ignores a late grouped response after toggling flat', async () => {
    const late = pending()
    vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)]))
      .mockReturnValueOnce(late.promise).mockResolvedValueOnce(page([card(2)]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group(); flat()
    await screen.findByText('Thẻ 2')
    await act(async () => late.resolve(page([card(3)])))
    expect(screen.queryByText('Thẻ 3')).toBeNull()
    expect(screen.queryByRole('button', { name: /Thu gọn danh sách/ })).toBeNull()
  })

  it('ignores grouped pagination after Board changes and resets collapse', async () => {
    const late = pending()
    vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)]))
      .mockResolvedValueOnce(page([card(1)], 70)).mockReturnValueOnce(late.promise).mockResolvedValueOnce(page([card(2)]))
    const view = render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('button', { name: 'Thu gọn danh sách Cần làm' })
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn danh sách Cần làm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    view.rerender(<TableView boardId="other" />)
    await screen.findByText('Thẻ 2')
    await act(async () => late.resolve(page([card(3)])))
    expect(screen.queryByText('Thẻ 3')).toBeNull()
    expect((screen.getByRole('combobox', { name: 'Nhóm theo' }) as HTMLSelectElement).value).toBe('')
  })

  it.each(['unavailable', 'loading', 'error', 'wrong-board'])('does not treat %s catalog as an empty Board', async status => {
    useBoardStore.setState({ boards: [{ ...useBoardStore.getState().boards[0], lists: [] }] })
    if (status === 'unavailable') vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    if (status === 'loading') useBoardStore.setState({ isLoading: true })
    if (status === 'error') useBoardStore.setState({ errorMessage: 'Synthetic error' })
    if (status === 'wrong-board') useBoardStore.setState({ boards: [] })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([]))
    render(<TableView boardId="board" />)
    await screen.findByText('Không có thẻ nào để hiển thị'); group()
    await waitFor(() => expect(screen.queryByText('Đang tải thẻ…')).toBeNull())
    expect(screen.queryByText('Board này chưa có danh sách nào để gom nhóm')).toBeNull()
    expect(screen.getByText('Không tìm thấy thẻ nào phù hợp với truy vấn')).toBeTruthy()
    expect(screen.queryByText('Không có thẻ')).toBeNull()
  })

  it('never silently drops Cards absent from the catalog', async () => {
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1, id(999))]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Thẻ 1')).toBeTruthy()
    expect(screen.queryByText('Không có thẻ')).toBeNull()
  })

  it('uses the existing FE mock transport including alias-to-UUID List IDs', async () => {
    useBoardStore.setState({ boards: [{ id: 'demo', name: 'Demo', workspaceId: 'ws', lists: [
      { id: 'todo-alias', title: 'Cần làm', cards: [{ id: 'card-alias', title: 'Thiết kế UI' }] },
      { id: 'doing-alias', title: 'Đang thực hiện', cards: [] },
    ] }] })
    render(<TableView boardId="demo" />)
    await screen.findByText('Thiết kế UI'); group()
    const todo = await screen.findByRole('rowgroup', { name: 'Nhóm danh sách Cần làm' })
    expect(within(todo).getByText('Thiết kế UI')).toBeTruthy()
    expect(screen.getByText('Không có thẻ')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('groups production API Cards without treating a populated local cache as a complete catalog', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1)]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group()
    await waitFor(() => expect(screen.queryByText('Đang tải thẻ…')).toBeNull())
    expect(within(screen.getByRole('rowgroup', { name: 'Nhóm danh sách Tên từ API' })).getByText('Thẻ 1')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Thu gọn danh sách Tên từ API' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Thu gọn danh sách Đang thực hiện' })).toBeNull()
    expect(screen.queryByText('Không có thẻ')).toBeNull()
  })

  it('API mode: groups without any catalog, preserves BE order and distinct IDs with duplicate names across pages', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    useBoardStore.setState({ boards: [] })
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)]))
      .mockResolvedValueOnce(page([card(2, id(101)), card(1)], 73))
      .mockResolvedValueOnce(page([card(3, id(101)), card(4), card(5, id(999))]))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findAllByRole('button', { name: 'Thu gọn danh sách Tên từ API' })
    const firstPage = screen.getAllByRole('rowgroup', { name: 'Nhóm danh sách Tên từ API' })
    expect(firstPage).toHaveLength(2)
    expect(within(firstPage[0]).getByText('Thẻ 2')).toBeTruthy()
    expect(within(firstPage[1]).getByText('Thẻ 1')).toBeTruthy()
    fireEvent.click(within(firstPage[0]).getByRole('button'))
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await screen.findByText('Thẻ 5')
    for (const [index, offset] of [[1, '0'], [2, '73']] as const) {
      const url = new URL(request.mock.calls[index][0], 'http://localhost')
      expect(url.pathname).toBe('/api/boards/board/cards')
      expect(Object.fromEntries(url.searchParams)).toEqual({ limit: '50', offset, archived: 'false', groupBy: 'list' })
    }
    const nextPage = screen.getAllByRole('rowgroup', { name: 'Nhóm danh sách Tên từ API' })
    expect(nextPage).toHaveLength(3)
    expect(within(nextPage[0]).getByRole('button').getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Thẻ 3')).toBeNull()
    expect(within(nextPage[1]).getAllByText(/^Thẻ /).map(node => node.textContent)).toEqual(['Thẻ 1', 'Thẻ 4'])
    fireEvent.click(within(nextPage[0]).getByRole('button'))
    expect(within(nextPage[0]).getAllByText(/^Thẻ /).map(node => node.textContent)).toEqual(['Thẻ 2', 'Thẻ 3'])
    expect(screen.queryByText('Không có thẻ')).toBeNull()
  })

  it.each([false, true])('API mode: empty response is a query result, not an empty Board/List (filtered=%s)', async filtered => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    useBoardStore.setState({ boards: [] })
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([]))
    render(<TableView boardId="board" />)
    await screen.findByText('Không có thẻ nào để hiển thị')
    if (filtered) selectFilter('Hạn chót', 'overdue')
    group()
    expect(await screen.findByText(filtered ? 'Không tìm thấy thẻ nào phù hợp với bộ lọc' : 'Không tìm thấy thẻ nào phù hợp với truy vấn')).toBeTruthy()
    expect(screen.queryByText('Board này chưa có danh sách nào để gom nhóm')).toBeNull()
    expect(screen.queryByText('Không có thẻ')).toBeNull()
    expect(screen.queryByRole('rowgroup', { name: /Nhóm danh sách/ })).toBeNull()
  })

  it('API mode: keeps Sort/Filter while grouping, paginating and returning flat without a catalog', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    useBoardStore.setState({ boards: [] })
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1)], 67))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tiêu đề thẻ' }))
    selectFilter('Hạn chót', 'upcoming')
    group()
    await screen.findByRole('button', { name: 'Thu gọn danh sách Tên từ API' })
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tải thêm' }).hasAttribute('disabled')).toBe(false))
    let params = new URL(String(request.mock.calls.at(-1)![0]), 'http://test').searchParams
    expect(Object.fromEntries(params)).toMatchObject({ offset: '67', groupBy: 'list', sortBy: 'title', sortDirection: 'asc', dueDateFilter: 'upcoming' })
    flat()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Thu gọn danh sách Tên từ API' })).toBeNull())
    params = new URL(String(request.mock.calls.at(-1)![0]), 'http://test').searchParams
    expect(params.has('groupBy')).toBe(false)
    expect(Object.fromEntries(params)).toMatchObject({ offset: '0', sortBy: 'title', sortDirection: 'asc', dueDateFilter: 'upcoming' })
  })

  it('does not declare Lists empty while a replacement query is pending or fails', async () => {
    const next = pending()
    vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)]))
      .mockResolvedValueOnce(page([card(1)])).mockReturnValueOnce(next.promise)
      .mockRejectedValueOnce(new Error('Synthetic failure'))
    render(<TableView boardId="board" />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByText('Không có thẻ')
    selectFilter('Hạn chót', 'overdue')
    expect(screen.queryByText('Không có thẻ')).toBeNull()
    await act(async () => next.resolve(page([card(1)])))
    await screen.findByText('Không có thẻ phù hợp với bộ lọc')
    selectFilter('Hạn chót', '')
    await screen.findByRole('alert')
    expect(screen.queryByText('Không có thẻ')).toBeNull()
    expect(screen.queryByText('Không có thẻ phù hợp với bộ lọc')).toBeNull()
  })

  it('BDD List View: always shows list groups with counts, empty state and collapse controls', () => {
    render(<ListView boardId="board" />)
    expect(screen.queryByRole('combobox', { name: 'Nhóm theo' })).toBeNull()
    expect(screen.getByText(/danh sách/, { selector: '.list-view-count' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Nhóm danh sách Cần làm' })).toBeTruthy()
    expect(screen.getByText('Không có thẻ')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn tất cả' }))
    expect(screen.queryByText('Thẻ 1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mở rộng tất cả' }))
    expect(screen.getByText('Thẻ 1')).toBeTruthy()
  })
})
