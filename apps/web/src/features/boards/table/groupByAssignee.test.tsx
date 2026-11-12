// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import * as dataMode from '../../../dataMode'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { ListView } from '../list/ListView'
import { GroupableKanban } from './AssigneeGroupedView'
import { TableView } from './TableView'
import { getTableCards, type AssigneeGroup, type TableCard } from './tableApi'
import { assigneeApi } from '../assignees/assigneeApi'
import { toggleAssignee } from '../assignees/assigneeData'
import { mockAssignableMembers } from '../../../mock/assignees'

vi.mock('./TablePreferences', () => ({ TablePreferences: ({ onChange }: { onChange: (value: string[]) => void }) =>
  <button onClick={() => onChange(['dueDate'])}>Ẩn hạn chót</button> }))
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const boardId = id(900)
const a = { userId: id(100), fullName: 'Nguyễn Văn A' }
const b = { userId: id(101), fullName: 'Trần Thị B' }
const c = { userId: id(102), fullName: 'Người thứ ba' }
const card = (n: number, assignees = [a]): TableCard => ({ id: id(n), title: `Thẻ ${n}`,
  listId: id(800), listTitle: 'Cần làm', position: `a${n}`, dueDate: null, assignees, labels: [] })
const dto = (person: typeof a) => ({ id: person.userId, fullName: person.fullName,
  email: 'synthetic@example.test', avatarUrl: null, initials: 'TV' })

// Synthetic boundary follows 9af2ac7: fan-out happens AFTER card pagination.
function page(cards: TableCard[], nextOffset: number | null = null) {
  const groups = new Map<string, AssigneeGroup>()
  for (const card of cards) {
    for (const person of card.assignees.length ? card.assignees : [{ userId: 'unassigned', fullName: 'Không có người được gán' }]) {
      const group = groups.get(person.userId) ?? { groupKey: person.userId,
        assigneeId: person.userId === 'unassigned' ? null : person.userId, title: person.fullName,
        isUnassigned: person.userId === 'unassigned', cards: [] }
      group.cards.push(card)
      groups.set(person.userId, group)
    }
  }
  return { data: { cards, nextOffset, groups: [...groups.values()] } }
}
let server: TableCard[]
let failure: 'POST' | 'DELETE' | null
const initialBoard = useBoardStore.getState()
const initialAuth = useAuthStore.getState()
beforeEach(() => {
  failure = null
  server = [card(1), card(2, [b]), card(3), card(4, [])]
  useBoardStore.setState({ boards: [{ id: boardId, name: 'FlowBoard', workspaceId: 'ws', role: 'Member',
    lists: [{ id: id(800), title: 'Cần làm', cards: server.map(item => ({ id: item.id, title: item.title, assignees: item.assignees.map(dto) })) }] }],
    isLoading: false, errorMessage: null })
  useAuthStore.setState({ token: 'synthetic-token', isAuthenticated: true })
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useBoardStore.setState(initialBoard); useAuthStore.setState(initialAuth) })
function transport() {
  return vi.spyOn(api, 'apiRequest').mockImplementation(async (path, init = {}) => {
    const method = init?.method ?? 'GET'
    if (method === failure) throw new Error('Synthetic API failure')
    if (method === 'GET') return page(server)
    const item = server.find(item => path.includes(item.id))!
    if (method === 'DELETE') item.assignees = item.assignees.filter(person => !path.endsWith(person.userId))
    if (method === 'POST') {
      const ids = JSON.parse(String(init.body)).userIds as string[]
      for (const person of [a, b, c]) if (ids.includes(person.userId) && !item.assignees.some(old => old.userId === person.userId)) item.assignees.push(person)
    }
    return { data: { cardId: item.id, assignees: item.assignees.map(dto) } }
  })
}
function group(mode = 'assignee') {
  fireEvent.change(screen.getByRole('combobox', { name: 'Group By' }), { target: { value: mode } })
}
const tableGroup = (name: string) => screen.getByRole('rowgroup', { name: `Nhóm người được gán ${name}` })
const viewGroup = (name: string) => screen.getByRole('region', { name: `Nhóm người được gán ${name}` })

describe('PBI-026 BDD Table (mocked HTTP, no live API/database)', () => {
  it('groups by member ID, fans multi-assigned cards out and keeps distinct members with identical names', async () => {
    server = [card(1, [a, { ...b, fullName: a.fullName }]), card(2), card(3, [])]
    transport()
    render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1'); group()
    const groups = await screen.findAllByRole('rowgroup', { name: `Nhóm người được gán ${a.fullName}` })
    expect(groups).toHaveLength(2)
    expect(within(groups[0]).getByText('Thẻ 2')).toBeTruthy()
    expect(within(groups[1]).queryByText('Thẻ 2')).toBeNull()
    expect(screen.getAllByText('Thẻ 1')).toHaveLength(2)
    expect(within(tableGroup('Không có người được gán')).getByText('Thẻ 3')).toBeTruthy()
  })

  it('BDD: DELETE of the last assignee reloads page zero and moves the card to unassigned', async () => {
    const request = transport()
    render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('rowgroup', { name: `Nhóm người được gán ${a.fullName}` })
    fireEvent.click(within(tableGroup(a.fullName)).getByRole('button', { name: 'Bỏ gán Nguyễn Văn A khỏi Thẻ 1' }))
    await waitFor(() => expect(within(tableGroup('Không có người được gán')).getByText('Thẻ 1')).toBeTruthy())
    expect(within(tableGroup(a.fullName)).queryByText('Thẻ 1')).toBeNull()
    expect(request.mock.calls.some(([path, init]) => path === `/api/cards/${id(1)}/assignees/${a.userId}` && init?.method === 'DELETE')).toBe(true)
    expect(request.mock.calls.at(-1)![0]).toContain('offset=0&groupBy=assignee')
  })

  it('BDD: all unassigned cards produce exactly the unassigned group', async () => {
    server = [card(1, []), card(2, [])]
    transport(); render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('rowgroup', { name: 'Nhóm người được gán Không có người được gán' })
    expect(screen.getAllByRole('rowgroup', { name: /Nhóm người được gán/ })).toHaveLength(1)
    expect(within(tableGroup('Không có người được gán')).getAllByText(/^Thẻ /)).toHaveLength(2)
  })

  it('BDD: honors BE active-members projection, never resurrects a departed member from stale Board cache', async () => {
    const board = useBoardStore.getState().boards[0]
    useBoardStore.setState({ boards: [{ ...board, lists: [{ ...board.lists[0], cards: [{ id: id(1), title: 'Thẻ 1',
      assignees: [dto({ userId: id(666), fullName: 'Thành viên đã rời Board' })] }] }] }] })
    // BE SQL has already stripped the departed assignment from both cards and groups.
    server = [card(1, [])]
    transport(); render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('rowgroup', { name: 'Nhóm người được gán Không có người được gán' })
    expect(within(tableGroup('Không có người được gán')).getByText('Thẻ 1')).toBeTruthy()
    expect(screen.queryByText('Thành viên đã rời Board')).toBeNull()
  })

  it('keeps the old group on DELETE error, then retries without losing other assignees', async () => {
    server = [card(1, [a, b])]; failure = 'DELETE'
    const request = transport()
    render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('rowgroup', { name: `Nhóm người được gán ${a.fullName}` })
    fireEvent.click(within(tableGroup(a.fullName)).getByRole('button', { name: 'Bỏ gán Nguyễn Văn A khỏi Thẻ 1' }))
    await screen.findByRole('alert')
    expect(within(tableGroup(a.fullName)).getByText('Thẻ 1')).toBeTruthy()
    expect(within(tableGroup(b.fullName)).getByText('Thẻ 1')).toBeTruthy()
    failure = null
    fireEvent.click(within(tableGroup(a.fullName)).getByRole('button', { name: 'Bỏ gán Nguyễn Văn A khỏi Thẻ 1' }))
    await waitFor(() => expect(screen.queryByRole('rowgroup', { name: `Nhóm người được gán ${a.fullName}` })).toBeNull())
    expect(within(tableGroup(b.fullName)).getByText('Thẻ 1')).toBeTruthy()
    expect(request.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
  })

  it('merges groups/cards across pages using nextOffset, retaining sort/filter, hidden columns and collapse across modes', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockImplementation(async path => {
      const params = new URL(path, 'http://test').searchParams
      return params.get('offset') === '73' ? page([card(1), card(3, [a, b])]) : page([card(1), card(2, [b])], 73)
    })
    render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tiêu đề thẻ' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Lọc Hạn chót' }), { target: { value: 'upcoming' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn hạn chót' })); group()
    await screen.findByRole('rowgroup', { name: `Nhóm người được gán ${a.fullName}` })
    fireEvent.click(within(tableGroup(a.fullName)).getByRole('button', { name: `Thu gọn nhóm ${a.fullName}` }))
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tải thêm' })).toBeNull())
    expect(new URL(request.mock.calls.at(-1)![0], 'http://test').searchParams.get('offset')).toBe('73')
    expect(request.mock.calls.at(-1)![0]).toContain('groupBy=assignee&sortBy=title&sortDirection=asc')
    expect(request.mock.calls.at(-1)![0]).toContain('dueDateFilter=upcoming')
    expect(screen.getAllByRole('rowgroup', { name: /Nhóm người được gán/ })).toHaveLength(2)
    expect(within(tableGroup(a.fullName)).queryByText('Thẻ 3')).toBeNull()
    fireEvent.click(within(tableGroup(a.fullName)).getByRole('button', { name: `Mở rộng nhóm ${a.fullName}` }))
    expect(within(tableGroup(a.fullName)).getAllByText(/^Thẻ /)).toHaveLength(2)
    fireEvent.click(within(tableGroup(a.fullName)).getByRole('button', { name: `Thu gọn nhóm ${a.fullName}` }))
    group('list'); await screen.findByRole('rowgroup', { name: /Nhóm danh sách/ }); group()
    await screen.findByRole('button', { name: `Mở rộng nhóm ${a.fullName}` })
    expect(request.mock.calls.at(-1)![0]).toContain('offset=0')
    expect(screen.getAllByRole('columnheader')).toHaveLength(4)
    expect(within(tableGroup(a.fullName)).getByRole('rowheader').getAttribute('colspan')).toBe('4')
  })

  it('invalidates Table groups after the existing card-detail assignment action succeeds', async () => {
    transport(); render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('rowgroup', { name: `Nhóm người được gán ${a.fullName}` })
    await act(async () => { await toggleAssignee(boardId, id(1), a.userId, false) })
    await waitFor(() => expect(within(tableGroup('Không có người được gán')).getByText('Thẻ 1')).toBeTruthy())
  })

  it('rejects missing or malformed assignee groups instead of guessing a response', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: { cards: [card(1)], nextOffset: null } })
    await expect(getTableCards(boardId, 0, { groupBy: 'assignee' })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    request.mockResolvedValue({ data: { ...page([card(1)]).data, groups: [{ ...page([card(1)]).data.groups[0], groupKey: 'wrong' }] } })
    await expect(getTableCards(boardId, 0, { groupBy: 'assignee' })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('retains previous rows and collapse after a grouped pagination failure and retries the exact offset', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)]))
      .mockResolvedValueOnce(page([card(1)], 67)).mockRejectedValueOnce(new Error('Synthetic error'))
      .mockResolvedValueOnce(page([card(2)]))
    render(<TableView boardId={boardId} />)
    await screen.findByText('Thẻ 1'); group()
    await screen.findByRole('rowgroup', { name: `Nhóm người được gán ${a.fullName}` })
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await screen.findByRole('alert')
    expect(within(tableGroup(a.fullName)).getByText('Thẻ 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await screen.findByText('Thẻ 2')
    expect(request.mock.calls[2][0]).toBe(request.mock.calls[3][0])
    expect(request.mock.calls[3][0]).toContain('offset=67&groupBy=assignee')
  })
})

describe.each(['kanban', 'list'] as const)('PBI-026 %s (synthetic HTTP and DOM drag events)', layout => {
  function view() {
    render(layout === 'kanban' ? <GroupableKanban boardId={boardId}><p>Kanban theo List</p></GroupableKanban> : <ListView boardId={boardId} />)
    group()
  }
  async function drag(source = a.fullName, destination = b.fullName) {
    await screen.findByRole('region', { name: `Nhóm người được gán ${source}` })
    const item = within(viewGroup(source)).getByText('Thẻ 1').closest('li')!
    fireEvent.dragStart(item, { dataTransfer: { setData: vi.fn() } })
    fireEvent.dragOver(viewGroup(destination))
    fireEvent.drop(viewGroup(destination))
  }
  it('groups and moves A → B through additive POST then source-only DELETE, preserving a third assignee', async () => {
    server = [card(1, [a, c]), card(2, [b]), card(4, [])]
    const request = transport(); view(); await drag()
    await waitFor(() => expect(screen.queryByRole('region', { name: `Nhóm người được gán ${a.fullName}` })).toBeNull())
    expect(within(viewGroup(b.fullName)).getByText('Thẻ 1')).toBeTruthy()
    expect(within(viewGroup(c.fullName)).getByText('Thẻ 1')).toBeTruthy()
    const writes = request.mock.calls.filter(([, init]) => init?.method !== 'GET')
    expect(writes.map(([, init]) => init?.method)).toEqual(['POST', 'DELETE'])
    expect(JSON.parse(String(writes[0][1]?.body))).toEqual({ userIds: [b.userId] })
    expect(writes[1][0]).toBe(`/api/cards/${id(1)}/assignees/${a.userId}`)
    expect(request.mock.calls.some(([path]) => path.endsWith('/move'))).toBe(false)
  })
  it.each(['POST', 'DELETE'] as const)('reports %s failure and renders confirmed assignments without claiming the move succeeded', async failedMethod => {
    failure = failedMethod
    const request = transport(); view(); await drag()
    await screen.findByRole('alert')
    expect(within(viewGroup(a.fullName)).getByText('Thẻ 1')).toBeTruthy()
    if (failedMethod === 'POST') {
      expect(within(viewGroup(b.fullName)).queryByText('Thẻ 1')).toBeNull()
      expect(request.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
    } else {
      await waitFor(() => expect(within(viewGroup(b.fullName)).getByText('Thẻ 1')).toBeTruthy())
    }
  })
  it('moves a sole assignee to unassigned and guards against deleting other assignments on multi-assigned cards', async () => {
    server = [card(1, [a, b]), card(4, [])]
    const request = transport(); view(); await drag(a.fullName, 'Không có người được gán')
    await screen.findByRole('alert')
    expect(request.mock.calls.filter(([, init]) => init?.method !== 'GET')).toHaveLength(0)
    fireEvent.click(within(viewGroup(a.fullName)).getByRole('button', { name: 'Bỏ gán Trần Thị B khỏi Thẻ 1' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: `Nhóm người được gán ${b.fullName}` })).toBeNull())
    await drag(a.fullName, 'Không có người được gán')
    await waitFor(() => expect(within(viewGroup('Không có người được gán')).getByText('Thẻ 1')).toBeTruthy())
  })
  it('offers keyboard-accessible reassignment and hides mutations for Observer', async () => {
    transport(); view()
    const control = await screen.findByRole('combobox', { name: `Chuyển Thẻ 1 từ ${a.fullName}` })
    fireEvent.change(control, { target: { value: b.userId } })
    await waitFor(() => expect(within(viewGroup(b.fullName)).getByText('Thẻ 1')).toBeTruthy())
    act(() => useBoardStore.setState({ boards: useBoardStore.getState().boards.map(board => ({ ...board, role: 'Observer' })) }))
    expect(screen.queryByRole('combobox', { name: /Chuyển Thẻ/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Bỏ gán/ })).toBeNull()
    expect(within(viewGroup(b.fullName)).getByText('Thẻ 1').closest('li')!.draggable).toBe(false)
  })

  it('merges paginated groups without duplicates, preserves collapse on mode switches and resets to offset zero', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockImplementation(async path =>
      new URL(path, 'http://test').searchParams.get('offset') === '73'
        ? page([card(1), card(3, [a, b])]) : page([card(1), card(2, [b])], 73))
    view()
    await screen.findByRole('region', { name: `Nhóm người được gán ${a.fullName}` })
    fireEvent.click(within(viewGroup(a.fullName)).getByRole('button', { name: `Thu gọn nhóm ${a.fullName}` }))
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tải thêm' })).toBeNull())
    expect(request.mock.calls.at(-1)![0]).toContain('offset=73&groupBy=assignee')
    expect(screen.getAllByRole('region', { name: /Nhóm người được gán/ })).toHaveLength(2)
    expect(within(viewGroup(a.fullName)).queryByText('Thẻ 3')).toBeNull()
    fireEvent.click(within(viewGroup(a.fullName)).getByRole('button', { name: `Mở rộng nhóm ${a.fullName}` }))
    expect(within(viewGroup(a.fullName)).getAllByRole('listitem')).toHaveLength(2)
    fireEvent.click(within(viewGroup(a.fullName)).getByRole('button', { name: `Thu gọn nhóm ${a.fullName}` }))
    group('list'); group()
    await screen.findByRole('button', { name: `Mở rộng nhóm ${a.fullName}` })
    expect(request.mock.calls.at(-1)![0]).toContain('offset=0&groupBy=assignee')
  })

  it('keeps the source group while DELETE is pending and prevents duplicate mutations', async () => {
    transport()
    let complete!: (result: ReturnType<typeof dto>[]) => void
    const remove = vi.spyOn(assigneeApi, 'toggle').mockImplementation(() => new Promise(resolve => { complete = resolve }))
    view()
    const source = await screen.findByRole('region', { name: `Nhóm người được gán ${a.fullName}` })
    const button = within(source).getByRole('button', { name: 'Bỏ gán Nguyễn Văn A khỏi Thẻ 1' })
    fireEvent.click(button); fireEvent.click(button)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(within(source).getByText('Thẻ 1')).toBeTruthy()
    await act(async () => {
      server[0].assignees = []
      complete([])
    })
    await waitFor(() => expect(within(viewGroup('Không có người được gán')).getByText('Thẻ 1')).toBeTruthy())
  })
})

it('FE mock transport: uses UUID aliases, excludes departed members and persists unassignment for regrouping', async () => {
  vi.mocked(dataMode.isMockMode).mockReturnValue(true)
  const member = mockAssignableMembers(boardId)[0]
  useBoardStore.setState({ boards: [{ id: boardId, name: 'Demo', workspaceId: 'ws', role: 'Member', lists: [{ id: 'todo', title: 'Cần làm', cards: [
    { id: 'demo-card', title: 'Demo', assignees: [member] },
    { id: 'departed-card', title: 'Departed', assignees: [{ ...member, id: 'departed', fullName: 'Đã rời Board' }] },
  ] }] }] })
  const first = await getTableCards(boardId, 0, { groupBy: 'assignee' })
  expect(first.groups).toHaveLength(2)
  expect(first.groups!.some(group => group.title === 'Đã rời Board')).toBe(false)
  const assigned = first.groups!.find(group => group.assigneeId)!
  const result = await assigneeApi.toggle(assigned.cards[0].id, assigned.assigneeId!, false)
  expect(result).toEqual([])
  // The production mutation publisher updates the local mock backing store after success.
  const { publishAssigneeChange } = await import('../assignees/assigneeChanges')
  publishAssigneeChange(boardId, assigned.cards[0].id, result)
  const next = await getTableCards(boardId, 0, { groupBy: 'assignee' })
  expect(next.groups).toHaveLength(1)
  expect(next.groups![0].isUnassigned).toBe(true)
  expect(next.groups![0].cards).toHaveLength(2)
})
