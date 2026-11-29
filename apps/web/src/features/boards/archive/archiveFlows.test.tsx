// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { KanbanBoard } from '../components/KanbanBoard'
import { KanbanCard } from '../components/KanbanCard'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board, BoardList } from '../types/board.types'
import { useArchiveStore } from './archiveStore'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
// Keep the production Board, menus, card modal, API client and stores. Replace
// only DnD/view infrastructure and unrelated card-detail features in this unit.
vi.mock('../table/BoardViews', () => ({ BoardViews: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('../dnd/BoardDragDrop', async () => {
  const { useContext } = await import('react')
  const { CardDetailsContext } = await import('../labels/CardDetailsContext')
  return {
    BoardDragDrop: ({ children }: { children: ReactNode }) => <>{children}</>,
    DroppableCardList: function Cards({ list }: { list: BoardList }) {
      const { openCard } = useContext(CardDetailsContext)
      return <ol>{list.cards.map(card => <li key={card.id}>
        <button type="button" onClick={() => openCard(card.id)}>Mở thẻ {card.title}</button>
      </li>)}</ol>
    },
  }
})
vi.mock('../activity/CardTitleEditor', () => ({ CardTitleEditor: () => null }))
vi.mock('../activity/CardActivityLog', () => ({ CardActivityLog: () => null }))
vi.mock('../assignees/CardAssignees', () => ({ CardAssignees: () => null }))
vi.mock('../checklists/CardChecklists', () => ({ CardChecklists: () => null }))
vi.mock('../comments/CardComments', () => ({ CardComments: () => null }))
vi.mock('../due-date/CardDueDate', () => ({ CardDueDate: () => null }))

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const boardId = uuid(1)
const otherBoardId = uuid(2)
const listId = uuid(10)
const emptyListId = uuid(11)
const cardId = uuid(20)
const timestamp = '2026-11-13T00:00:00.000Z'
const archiveError = 'Đã xảy ra lỗi trong quá trình lưu trữ. Vui lòng thử lại sau.'
const forbidden = 'Bạn không có quyền thực hiện thao tác này.'
const missingList = 'Không thể khôi phục thẻ. List ban đầu không còn tồn tại.'
type Kind = 'card' | 'list'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function board(role: Board['role'] = 'Member', id = boardId): Board {
  return { id, workspaceId: uuid(3), name: `Synthetic Board ${id}`, role, lists: [
    { id: listId, title: 'Todo', cards: [
      { id: uuid(19), title: 'Before', position: 'a0' },
      { id: cardId, title: 'Target', position: 'a1' },
      { id: uuid(21), title: 'After', position: 'a2' },
    ] },
    { id: emptyListId, title: 'Empty', cards: [] },
  ] }
}
function activePayload(value: Board) {
  return { data: {
    cards: value.lists.flatMap(list => list.cards.map(card => ({ ...card, listId: list.id, listTitle: list.title,
      dueDate: card.dueDate ?? null, assignees: [], labels: [] }))),
    lists: value.lists.map((list, position) => ({ id: list.id, title: list.title, position })),
    nextOffset: null,
  } }
}
function archivedPayload(value: Board, kind: Kind) {
  return { data: {
    lists: kind === 'list' ? [{ id: listId, boardId: value.id, title: 'Todo', position: 0, isArchived: true, updatedAt: timestamp }] : [],
    cards: value.lists[0].cards.filter(card => kind === 'list' || card.id === cardId).map(card => ({
      ...card, listId, listTitle: 'Todo', dueDate: null, isArchived: true, updatedAt: timestamp,
    })),
  } }
}
const noArchived = () => ({ data: { cards: [], lists: [] } })
function withoutArchived(value: Board, kind: Kind): Board {
  return { ...value, lists: kind === 'list' ? value.lists.filter(list => list.id !== listId)
    : value.lists.map(list => ({ ...list, cards: list.cards.filter(card => card.id !== cardId) })) }
}
function patchPayload(kind: Kind, archived: boolean) {
  return { data: { id: kind === 'card' ? cardId : listId, listId, boardId, title: 'Todo',
    position: kind === 'card' ? 'a1' : 0, dueDate: null, isArchived: archived, createdAt: timestamp, updatedAt: timestamp } }
}
function failure(status: number, code: string) {
  // Deliberately avoid the UI wording: the FE must choose the BDD message from
  // status/code, rather than accidentally passing by echoing this fixture.
  return Response.json({ error: { code, message: 'Synthetic server error' } }, { status })
}

let active: ReturnType<typeof activePayload>
let archived: { data: {
  lists: ReturnType<typeof archivedPayload>['data']['lists']
  cards: (Omit<ReturnType<typeof archivedPayload>['data']['cards'][number], 'isArchived'> & { isArchived?: boolean })[]
} }
let patch: (path: string, init: RequestInit) => Promise<Response>
let remove: (path: string) => Promise<Response>
let read: ((path: string) => Promise<Response>) | undefined
const fetcher = vi.fn<(path: string, init: RequestInit) => Promise<Response>>()
const savedShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const savedClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open') } })
  useAuthStore.setState({ token: 'synthetic-pbi035-token', isAuthenticated: true })
  useArchiveStore.setState({ boards: {} })
  useBoardStore.setState({ boards: [board()], currentBoardId: boardId, isLoading: false, errorMessage: null })
  active = activePayload(board())
  archived = noArchived()
  read = undefined
  patch = async path => { throw new Error(`Unexpected test PATCH: ${path}`) }
  remove = async path => { throw new Error(`Unexpected test DELETE: ${path}`) }
  fetcher.mockReset().mockImplementation(async (path, init) => {
    if (init.method === 'PATCH') return patch(path, init)
    if (init.method === 'DELETE') return remove(path)
    if (init.method !== 'GET') throw new Error(`Unexpected test method: ${init.method}`)
    if (read) return read(path)
    const url = new URL(path, 'http://localhost')
    if (url.pathname === `/api/boards/${boardId}/archived`) return Response.json(archived)
    if (url.pathname === `/api/boards/${boardId}/cards`) {
      expect(url.searchParams.get('archived')).toBe('false')
      expect(url.searchParams.get('groupBy')).toBe('list')
      return Response.json(active)
    }
    throw new Error(`Unexpected test GET: ${path}`)
  })
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAuthStore.setState({ token: null, isAuthenticated: false })
  useArchiveStore.setState({ boards: {} })
  useBoardStore.setState({ boards: [], currentBoardId: null })
})
afterAll(() => {
  if (savedShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', savedShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (savedClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', savedClose)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

function ConnectedBoard() {
  const current = useBoardStore(state => state.boards.find(item => item.id === state.currentBoardId))
  return current ? <KanbanBoard board={current} onBack={() => {}} /> : null
}
const currentBoard = () => useBoardStore.getState().getBoardById(boardId)!
const patches = () => fetcher.mock.calls.filter(([, init]) => init.method === 'PATCH')
async function mount() {
  render(<ConnectedBoard />)
  await waitFor(() => expect(useArchiveStore.getState().boards[boardId]?.catalogReady).toBe(true))
}
async function openArchived() {
  fireEvent.click(screen.getByRole('button', { name: 'Mở mục đã lưu trữ' }))
  await waitFor(() => expect(useArchiveStore.getState().boards[boardId]?.loading).toBe(false))
  return screen.getByRole('dialog', { name: 'Mục đã lưu trữ' })
}
function archiveButton(kind: Kind) {
  if (kind === 'card') {
    fireEvent.click(screen.getByRole('button', { name: 'Mở thẻ Target' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thao tác cho thẻ' }))
    return within(screen.getByRole('dialog', { name: 'Chi tiết thẻ: Target' })).getByRole('button', { name: 'Lưu trữ thẻ' })
  }
  const trigger = screen.queryByLabelText('Menu List Todo') ?? screen.getByLabelText('Menu danh sách Todo')
  fireEvent.click(trigger)
  return screen.getByRole('button', { name: 'Lưu trữ List' })
}
function prepareRestore(kind: Kind) {
  archived = archivedPayload(board(), kind)
  active = activePayload(withoutArchived(board(), kind))
  useBoardStore.setState({ boards: [withoutArchived(board(), kind)] })
}

describe('Kanban archive and permanent card deletion', () => {
  it('shows pending deletion only in the confirmation and clears it on completion', async () => {
    prepareRestore('card')
    const pending = deferred<Response>()
    remove = () => pending.promise
    await mount()
    const catalog = await openArchived()
    fireEvent.click(within(catalog).getByRole('button', { name: 'Xóa vĩnh viễn thẻ Target' }))
    const dialog = screen.getByRole('dialog', { name: 'Xóa vĩnh viễn thẻ' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận xóa' }))
    expect(within(dialog).getByRole('button', { name: 'Đang xóa…' })).toHaveProperty('disabled', true)
    expect(within(catalog).queryByText('Đang gửi yêu cầu…')).toBeNull()
    archived = noArchived()
    await act(async () => { pending.resolve(Response.json({ data: { id: cardId, deleted: true } })) })
    expect(screen.queryByRole('dialog', { name: 'Xóa vĩnh viễn thẻ' })).toBeNull()
    expect(within(catalog).getByText('Đã xóa “Target”.')).toBeTruthy()
  })

  it('ends the spinner after a timeout and checks the archive without repeating the delete', async () => {
    prepareRestore('card')
    await mount()
    const catalog = await openArchived()
    const controller = new AbortController()
    const timer = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(controller.signal)
    try {
      remove = () => new Promise<Response>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
      })
      fireEvent.click(within(catalog).getByRole('button', { name: 'Xóa vĩnh viễn thẻ Target' }))
      const dialog = screen.getByRole('dialog', { name: 'Xóa vĩnh viễn thẻ' })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận xóa' }))
      await act(async () => { controller.abort(new DOMException('Timed out', 'TimeoutError')) })
      expect(within(dialog).queryByRole('button', { name: 'Đang xóa…' })).toBeNull()
      expect(within(dialog).getByRole('alert').textContent).toContain('Máy chủ phản hồi chậm')
      expect(fetcher.mock.calls.filter(([, init]) => init.method === 'DELETE')).toHaveLength(1)
    } finally { timer.mockRestore() }
  })
  it('archives from the card menu, then deletes only after explicit confirmation', async () => {
    const originalBoard = board()
    const target = originalBoard.lists[0].cards[1]
    patch = async () => {
      archived = archivedPayload(originalBoard, 'card')
      active = activePayload(withoutArchived(originalBoard, 'card'))
      return Response.json(patchPayload('card', true))
    }
    remove = async path => {
      expect(path).toBe(`/api/cards/${cardId}`)
      archived = noArchived()
      return Response.json({ data: { id: cardId, deleted: true } })
    }
    await mount()
    const kanban = render(<ol><KanbanCard card={target} boardId={boardId} canUpdate /></ol>)

    fireEvent.click(screen.getByRole('button', { name: 'Thao tác thẻ Target' }))
    const menu = screen.getByRole('dialog', { name: 'Thao tác với thẻ' })
    expect(within(menu).queryByRole('button', { name: /xóa vĩnh viễn/i })).toBeNull()
    fireEvent.click(within(menu).getByRole('button', { name: 'Lưu trữ thẻ' }))
    await waitFor(() => expect(currentBoard().lists[0].cards.some(card => card.id === cardId)).toBe(false))
    expect(patches()[0][0]).toBe(`/api/cards/${cardId}/archive`)
    kanban.unmount()

    const catalog = await openArchived()
    const deleteButton = within(catalog).getByRole('button', { name: 'Xóa vĩnh viễn thẻ Target' })
    fireEvent.click(deleteButton)
    const confirmation = () => screen.getByRole('dialog', { name: 'Xóa vĩnh viễn thẻ' })
    fireEvent.click(within(confirmation()).getByRole('button', { name: 'Hủy' }))
    expect(fetcher.mock.calls.some(([, init]) => init.method === 'DELETE')).toBe(false)

    fireEvent.click(deleteButton)
    fireEvent.click(within(confirmation()).getByRole('button', { name: 'Xác nhận xóa' }))
    await waitFor(() => expect(within(catalog).queryByText('Target')).toBeNull())
    expect(fetcher.mock.calls.filter(([, init]) => init.method === 'DELETE')).toHaveLength(1)
  })

  it('does not offer deletion for a card that is only visible because its list is archived', async () => {
    prepareRestore('list')
    archived.data.cards = archived.data.cards.map((card, index) => ({ ...card, isArchived: index === 0 ? false : undefined }))
    await mount()
    const catalog = await openArchived()
    expect(within(catalog).getByText('Target')).toBeTruthy()
    expect(within(catalog).queryByRole('button', { name: 'Xóa vĩnh viễn thẻ Target' })).toBeNull()
    expect(within(catalog).queryByRole('button', { name: 'Xóa vĩnh viễn thẻ Before' })).toBeNull()
  })

  it('offers deletion for an archived card in an active list when the catalog omits its archive flag', async () => {
    prepareRestore('card')
    archived.data.cards = archived.data.cards.map(card => ({ ...card, isArchived: undefined }))
    await mount()
    const catalog = await openArchived()
    const deleteButton = within(catalog).getByRole<HTMLButtonElement>('button', { name: 'Xóa vĩnh viễn thẻ Target' })
    expect(deleteButton.disabled).toBe(false)
  })
})

describe('PBI-035 pending and failed writes', () => {
  it.each([
    { kind: 'card', status: 500, code: 'INTERNAL_ERROR', message: archiveError },
    { kind: 'list', status: 500, code: 'INTERNAL_ERROR', message: archiveError },
    { kind: 'card', status: 403, code: 'FORBIDDEN', message: forbidden },
    { kind: 'list', status: 403, code: 'FORBIDDEN', message: forbidden },
  ] as const)('archive $kind keeps its position while pending and after HTTP $status', async scenario => {
    const pending = deferred<Response>()
    patch = () => pending.promise
    await mount()
    const before = currentBoard()
    const dataBefore = useArchiveStore.getState().boards[boardId].data
    const button = archiveButton(scenario.kind)
    const requestsBefore = fetcher.mock.calls.length

    fireEvent.click(button)
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(currentBoard()).toBe(before)
    expect(screen.getByRole('button', { name: 'Mở thẻ Target' })).toBeDefined()
    fireEvent.click(button)
    await act(async () => { await useArchiveStore.getState().mutate(boardId, scenario.kind, scenario.kind === 'card' ? cardId : listId, true) })
    expect(patches()).toHaveLength(1)

    await act(async () => { pending.resolve(failure(scenario.status, scenario.code)) })
    await screen.findAllByText(scenario.message)
    expect(currentBoard()).toBe(before)
    expect(useArchiveStore.getState().boards[boardId].data).toBe(dataBefore)
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(fetcher.mock.calls).toHaveLength(requestsBefore + 1)
  })

  it.each([
    { kind: 'card', status: 500, code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi trong quá trình khôi phục. Vui lòng thử lại sau.' },
    { kind: 'list', status: 500, code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi trong quá trình khôi phục. Vui lòng thử lại sau.' },
    { kind: 'card', status: 403, code: 'FORBIDDEN', message: forbidden },
    { kind: 'list', status: 403, code: 'FORBIDDEN', message: forbidden },
    { kind: 'card', status: 404, code: 'LIST_NOT_FOUND', message: missingList },
  ] as const)('restore $kind retains archived data and reports HTTP $status/$code', async scenario => {
    prepareRestore(scenario.kind)
    const pending = deferred<Response>()
    patch = () => pending.promise
    await mount()
    const dialog = await openArchived()
    if (scenario.kind === 'list') fireEvent.click(within(dialog).getByRole('tab', { name: /Danh sách/ }))
    const button = within(dialog).getByRole('button', {
      name: scenario.kind === 'card' ? 'Gửi về bảng thẻ Target' : 'Gửi về bảng danh sách Todo',
    })
    const before = currentBoard()
    const dataBefore = useArchiveStore.getState().boards[boardId].data
    const requestsBefore = fetcher.mock.calls.length

    fireEvent.click(button)
    fireEvent.click(button)
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(within(dialog).getByText(scenario.kind === 'card' ? 'Target' : 'Todo')).toBeDefined()
    expect(currentBoard()).toBe(before)
    expect(useArchiveStore.getState().boards[boardId].data).toBe(dataBefore)
    expect(patches()).toHaveLength(1)
    await act(async () => { pending.resolve(failure(scenario.status, scenario.code)) })

    await screen.findAllByText(scenario.message)
    expect(within(dialog).getByText(scenario.kind === 'card' ? 'Target' : 'Todo')).toBeDefined()
    expect(currentBoard()).toBe(before)
    expect(useArchiveStore.getState().boards[boardId].data).toBe(dataBefore)
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(fetcher.mock.calls).toHaveLength(requestsBefore + 1)
  })
})

describe('PBI-035 confirmed writes and authoritative refresh', () => {
  it.each([true, false])('List archived=%s sends one List PATCH, then rebuilds the List and children from GET', async isArchived => {
    if (!isArchived) prepareRestore('list')
    await mount()
    const button = isArchived ? archiveButton('list')
      : await (async () => {
        const dialog = await openArchived()
        fireEvent.click(within(dialog).getByRole('tab', { name: /Danh sách/ }))
        return within(dialog).getByRole('button', { name: 'Gửi về bảng danh sách Todo' })
      })()
    const pendingPatch = deferred<Response>()
    const pendingActive = deferred<Response>()
    const pendingArchived = deferred<Response>()
    patch = () => pendingPatch.promise
    read = path => path.endsWith('/archived') ? pendingArchived.promise : pendingActive.promise
    const before = currentBoard()
    const requestStart = fetcher.mock.calls.length

    fireEvent.click(button)
    fireEvent.click(button)
    expect(currentBoard()).toBe(before)
    await act(async () => { pendingPatch.resolve(Response.json(patchPayload('list', isArchived))) })
    await waitFor(() => expect(fetcher.mock.calls.length).toBe(requestStart + 3))
    expect(currentBoard()).toBe(before)
    const fresh = board()
    fresh.lists[0].title = 'Todo from BE'
    fresh.lists[0].cards = [{ id: uuid(25), title: 'Child from BE', position: 'a5', dueDate: '2026-12-01T00:00:00.000Z' }]
    await act(async () => {
      pendingActive.resolve(Response.json(activePayload(isArchived ? withoutArchived(board(), 'list') : fresh)))
      pendingArchived.resolve(Response.json(isArchived ? archivedPayload(board(), 'list') : noArchived()))
    })
    await waitFor(() => expect(useArchiveStore.getState().boards[boardId].needsRefresh).toBe(false))

    expect(patches()).toHaveLength(1)
    expect(patches()[0][0]).toBe(`/api/boards/${boardId}/lists/${listId}/${isArchived ? 'archive' : 'restore'}`)
    expect(JSON.parse(patches()[0][1].body as string)).toEqual(isArchived ? { isArchived: true } : {})
    const callsAfter = fetcher.mock.calls.slice(requestStart)
    expect(callsAfter.map(([, init]) => init.method)).toEqual(['PATCH', 'GET', 'GET'])
    if (isArchived) {
      expect(currentBoard().lists.map(list => list.id)).toEqual([emptyListId])
      expect(useArchiveStore.getState().boards[boardId].data?.cards.map(card => card.id)).toEqual([uuid(19), cardId, uuid(21)])
      expect(useArchiveStore.getState().boards[boardId].data?.lists.map(list => list.id)).toEqual([listId])
    } else {
      expect(currentBoard().lists[0]).toMatchObject({ title: 'Todo from BE', cards: [{ id: uuid(25), title: 'Child from BE', position: 'a5', dueDate: '2026-12-01T00:00:00.000Z' }] })
      expect(currentBoard().lists[0].cards).toHaveLength(1)
      expect(useArchiveStore.getState().boards[boardId].data).toEqual(noArchived().data)
    }
  })

  it.each(['active', 'archived'] as const)('successful PATCH with failed %s GET retries reads without repeating the write', async failedRead => {
    await mount()
    const button = archiveButton('card')
    const before = currentBoard()
    const dataBefore = useArchiveStore.getState().boards[boardId].data
    patch = async () => Response.json(patchPayload('card', true))
    active = activePayload(withoutArchived(board(), 'card'))
    archived = archivedPayload(board(), 'card')
    read = async path => (path.endsWith('/archived') === (failedRead === 'archived'))
      ? failure(500, 'INTERNAL_ERROR') : Response.json(path.endsWith('/archived') ? archived : active)

    fireEvent.click(button)
    await waitFor(() => expect(useArchiveStore.getState().boards[boardId].error).toContain('Không thể làm mới'))
    expect(useArchiveStore.getState().boards[boardId].needsRefresh).toBe(true)
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(currentBoard()).toBe(before)
    expect(useArchiveStore.getState().boards[boardId].data).toBe(dataBefore)
    await act(async () => { await useArchiveStore.getState().mutate(boardId, 'card', cardId, true) })
    expect(patches()).toHaveLength(1)

    const retryStart = fetcher.mock.calls.length
    read = undefined
    // The still-open card modal and Board both expose the same GET-only retry.
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Chi tiết thẻ: Target' }))
      .getByRole('button', { name: 'Thử lại bước đọc dữ liệu' }))
    await waitFor(() => expect(useArchiveStore.getState().boards[boardId].needsRefresh).toBe(false))
    expect(fetcher.mock.calls.slice(retryStart).map(([, init]) => init.method)).toEqual(['GET', 'GET'])
    expect(patches()).toHaveLength(1)
    expect(currentBoard().lists[0].cards.map(card => card.id)).toEqual([uuid(19), uuid(21)])
    expect(useArchiveStore.getState().boards[boardId].data?.cards.map(card => card.id)).toEqual([cardId])
  })
})

describe('PBI-035 permissions and Board isolation', () => {
  it('Observer reads archived cards/Lists but has no archive or restore actions, including card details', async () => {
    const observer = board('Observer')
    observer.lists = [{ id: uuid(51), title: 'Live', cards: [{ id: uuid(52), title: 'Live card', position: 'a0' }] }]
    useBoardStore.setState({ boards: [observer] })
    active = activePayload(observer)
    archived = archivedPayload(board('Observer'), 'list')
    await mount()
    expect(screen.queryByRole('button', { name: 'Lưu trữ List' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mở thẻ Live card' }))
    const detail = screen.getByRole('dialog', { name: 'Chi tiết thẻ: Live card' })
    expect(within(detail).queryByRole('button', { name: 'Lưu trữ thẻ' })).toBeNull()
    fireEvent.click(within(detail).getByRole('button', { name: 'Đóng cửa sổ' }))
    const dialog = await openArchived()
    expect(within(dialog).getByText('Target')).toBeDefined()
    fireEvent.click(within(dialog).getByRole('tab', { name: /Danh sách/ }))
    expect(within(dialog).getByText('Todo')).toBeDefined()
    expect(within(dialog).queryByRole('button', { name: /Gửi về bảng/ })).toBeNull()
    expect(fetcher.mock.calls.some(([path, init]) => path === `/api/boards/${boardId}/archived` && init.method === 'GET')).toBe(true)
    const callsBefore = fetcher.mock.calls.length
    for (const kind of ['card', 'list'] as const) {
      for (const isArchived of [true, false]) {
        await act(async () => { await useArchiveStore.getState().mutate(boardId, kind, kind === 'card' ? cardId : listId, isArchived) })
      }
    }
    expect(fetcher.mock.calls).toHaveLength(callsBefore)
    expect(patches()).toHaveLength(0)
  })

  it.each(['GET', 'PATCH'] as const)('late %s from Board A never changes Board B or its archived items', async pendingMethod => {
    const other = { ...board('Member', otherBoardId), lists: [{ id: uuid(50), title: 'Board B list', cards: [] }] }
    const oldActive = deferred<Response>()
    const oldArchived = deferred<Response>()
    const oldPatch = deferred<Response>()
    useBoardStore.setState({ boards: [board(), other] })
    if (pendingMethod === 'GET') read = path => path.endsWith('/archived') ? oldArchived.promise : oldActive.promise
    else patch = () => oldPatch.promise
    render(<ConnectedBoard />)
    if (pendingMethod === 'PATCH') {
      await waitFor(() => expect(useArchiveStore.getState().boards[boardId]?.catalogReady).toBe(true))
      fireEvent.click(archiveButton('list'))
    }
    read = async path => {
      const isOther = path.includes(`/boards/${otherBoardId}/`)
      return Response.json(path.endsWith('/archived') ? isOther ? noArchived() : archivedPayload(board(), 'list')
        : activePayload(isOther ? other : withoutArchived(board(), 'list')))
    }
    act(() => useBoardStore.getState().setCurrentBoardId(otherBoardId))
    await waitFor(() => expect(useArchiveStore.getState().boards[otherBoardId]?.catalogReady).toBe(true))
    const boardBBefore = useBoardStore.getState().getBoardById(otherBoardId)
    const archiveBBefore = useArchiveStore.getState().boards[otherBoardId]

    await act(async () => {
      if (pendingMethod === 'GET') {
        oldActive.resolve(Response.json(activePayload(withoutArchived(board(), 'list'))))
        oldArchived.resolve(Response.json(archivedPayload(board(), 'list')))
      } else oldPatch.resolve(Response.json(patchPayload('list', true)))
    })
    await waitFor(() => expect(useArchiveStore.getState().boards[boardId]?.data?.lists.map(list => list.id)).toEqual([listId]))
    expect(useBoardStore.getState().currentBoardId).toBe(otherBoardId)
    expect(useBoardStore.getState().getBoardById(otherBoardId)).toBe(boardBBefore)
    expect(useArchiveStore.getState().boards[otherBoardId]).toBe(archiveBBefore)
    expect(screen.getByRole('region', { name: `Các danh sách của bảng Synthetic Board ${otherBoardId}` })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Mở thẻ Target' })).toBeNull()
  })
})
