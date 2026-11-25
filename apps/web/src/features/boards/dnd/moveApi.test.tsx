// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import { KanbanBoard } from '../components/KanbanBoard'
import type { Board } from '../types/board.types'
import { intentAt } from './model'
import { boardMoveController } from './storePort'
import { cardMoveWriter } from './moveApi'
import { useArchiveStore } from '../archive/archiveStore'

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const todo = '11111111-1111-4111-8111-111111111111'
const doing = '22222222-2222-4222-8222-222222222222'
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const bug = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const now = '2026-11-05T10:00:00.000Z'
const dto = (overrides = {}) => ({ id, listId: doing, title: 'Server title', position: 'a0', dueDate: null, createdAt: now, updatedAt: now, ...overrides })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const board = () => useBoardStore.getState().boards[0]
const card = () => board().lists.flatMap(list => list.cards).find(item => item.id === id)!
function deferred() { let resolve!: (value: Response) => void; const promise = new Promise<Response>(done => { resolve = done }); return { promise, resolve } }
function Live() { const current = useBoardStore(state => state.boards[0]); return <KanbanBoard board={current} onBack={() => {}} /> }
async function move(slot = 0) { return boardMoveController.move(intentAt(board(), id, doing, slot)!) }
async function mountBoard() {
  const view = render(<Live />)
  await waitFor(() => expect(useArchiveStore.getState().boards[board().id]?.catalogReady).toBe(true))
  return view
}
async function openSidebarMove() {
  await mountBoard()
  fireEvent.click(screen.getByRole('listitem', { name: 'Di chuyển thẻ Test Activity 019' }))
  const dialog = screen.getByRole('dialog', { name: 'Chi tiết thẻ: Test Activity 019' })
  const sidebar = within(dialog).getByRole('complementary', { name: 'Thao tác với thẻ' })
  fireEvent.click(within(sidebar).getByRole('button', { name: 'Di chuyển thẻ' }))
  return { dialog, popover: within(dialog).getByRole('dialog', { name: 'Di chuyển thẻ' }) }
}
function withBoardReads(transport: (path: string, init: RequestInit) => Promise<Response> | Response) {
  const snapshot = structuredClone(board())
  return async (path: string, init: RequestInit) => {
    const url = new URL(path, 'http://localhost')
    if (init.method === 'GET' && url.pathname === `/api/boards/${snapshot.id}/archived`) {
      return json({ data: { cards: [], lists: [] } })
    }
    if (init.method === 'GET' && url.pathname === `/api/boards/${snapshot.id}/labels`) {
      return json({ data: snapshot.labels ?? [] })
    }
    if (init.method === 'GET' && url.pathname === `/api/boards/${snapshot.id}/cards`) {
      expect(url.searchParams.get('archived')).toBe('false')
      expect(url.searchParams.get('groupBy')).toBe('list')
      return json({ data: { nextOffset: null,
        lists: snapshot.lists.map((list, position) => ({ id: list.id, title: list.title, position })),
        cards: snapshot.lists.flatMap(list => list.cards.map(item => ({ ...item, listId: list.id, listTitle: list.title,
          dueDate: item.dueDate ?? null, assignees: [], labels: (snapshot.labels ?? []).filter(label => item.labelIds?.includes(label.id)),
        }))),
      } })
    }
    return transport(path, init)
  }
}

beforeEach(() => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: null, token: 'synthetic-move-token', isAuthenticated: true })
  useArchiveStore.setState({ boards: {} })
  const initial: Board = { id: crypto.randomUUID(), workspaceId: 'synthetic', name: 'Move Board', role: 'Member',
    labels: [{ id: bug, name: 'Bug', color: 'red' }],
    lists: [{ id: todo, title: 'To Do', cards: [{ id, title: 'Test Activity 019', position: 'a1', labelIds: [bug], dueDate: '2026-12-30T10:00:00.000Z' }] },
      { id: doing, title: 'Doing', cards: [] }] }
  useBoardStore.setState({ boards: [initial] })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false } })
})
afterEach(() => { cleanup(); boardMoveController.close(board().id); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('move API integration (simulated HTTP, no real database)', () => {
  it('moves a card from the modal sidebar and reflects the optimistic result after the API confirms', async () => {
    const transport = vi.fn(async (path: string, init: RequestInit) => {
      if (path === `/api/cards/${id}/move`) {
        expect(init.method).toBe('PATCH')
        expect(JSON.parse(String(init.body))).toEqual({ targetListId: doing, position: 'a0' })
        return json({ data: dto() })
      }
      if (path === `/api/cards/${id}/checklists`) return json({ data: { checklists: [] } })
      if (path === `/api/cards/${id}/attachments`) return json({ data: { cardId: id, attachments: [], coverAttachment: null } })
      throw new Error(`Unexpected request: ${path}`)
    })
    vi.stubGlobal('fetch', withBoardReads(transport))
    const { dialog, popover } = await openSidebarMove()

    fireEvent.change(within(popover).getByRole('combobox', { name: 'Danh sách đích' }), { target: { value: doing } })
    fireEvent.change(within(popover).getByRole('combobox', { name: 'Vị trí' }), { target: { value: 'start' } })
    await act(async () => { fireEvent.click(within(popover).getByRole('button', { name: 'Di chuyển thẻ' })) })

    await waitFor(() => expect(board().lists[0].cards).toEqual([]))
    expect(board().lists[1].cards.map(item => item.id)).toEqual([id])
    expect(transport).toHaveBeenCalledWith(`/api/cards/${id}/move`, expect.objectContaining({ method: 'PATCH' }))
    expect(within(dialog).queryByRole('dialog', { name: 'Di chuyển thẻ' })).toBeNull()
  })

  it('rolls back a sidebar move and shows a toast when the existing move API rejects it', async () => {
    const transport = vi.fn(async (path: string) => {
      if (path === `/api/cards/${id}/move`) return json({ error: { code: 'SYNTHETIC_FAILURE', message: 'Move rejected' } }, 500)
      if (path === `/api/cards/${id}/checklists`) return json({ data: { checklists: [] } })
      if (path === `/api/cards/${id}/attachments`) return json({ data: { cardId: id, attachments: [], coverAttachment: null } })
      throw new Error(`Unexpected request: ${path}`)
    })
    vi.stubGlobal('fetch', withBoardReads(transport))
    const { dialog, popover } = await openSidebarMove()
    const before = structuredClone(board())

    await act(async () => { fireEvent.click(within(popover).getByRole('button', { name: 'Di chuyển thẻ' })) })

    expect(board()).toEqual(before)
    expect(within(dialog).getByRole('alert').textContent).toContain('Move rejected')
    expect(transport.mock.calls.filter(([path]) => path === `/api/cards/${id}/move`)).toHaveLength(1)
  })

  it('PATCHes To Do → Doing, reopens Modal, reads CARD_MOVED from API and renders its historical source/destination', async () => {
    const content = "Synthetic Actor đã di chuyển thẻ 'Test Activity 019' từ 'To Do' sang 'Doing'"
    const activity = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', cardId: id, actorId: other,
      actorName: 'Synthetic Actor', type: 'CARD_MOVED', content, createdAt: now }
    let committed = false
    const reads: unknown[] = []
    const transport = vi.fn(async (path: string, init: RequestInit) => {
      if (path === `/api/cards/${id}/move`) {
        expect(init.method).toBe('PATCH')
        expect(JSON.parse(String(init.body))).toEqual({ targetListId: doing, position: 'a0' })
        committed = true
        return json({ data: dto() })
      }
      if (path === `/api/cards/${id}/activities?limit=100`) {
        expect(init.method).toBe('GET')
        const activities = committed ? [activity] : []
        reads.push(activities)
        return json({ data: activities })
      }
      if (path === `/api/cards/${id}/checklists`) return json({ data: { checklists: [] } })
      if (path === `/api/cards/${id}/attachments`) return json({ data: { cardId: id, attachments: [], coverAttachment: null } })
      throw new Error(`Unexpected request: ${path}`)
    })
    vi.stubGlobal('fetch', withBoardReads(transport))
    await mountBoard()
    fireEvent.click(screen.getByRole('listitem', { name: 'Di chuyển thẻ Test Activity 019' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hiện chi tiết' }))
    await screen.findByText('Chưa có hoạt động.')
    fireEvent.click(screen.getByRole('button', { name: 'Đóng cửa sổ' }))
    await act(async () => { expect(await move()).toBe(true) })
    expect(board().lists[0].cards).toEqual([])
    expect(card()).toMatchObject({ title: 'Test Activity 019', labelIds: [bug], dueDate: '2026-12-30T10:00:00.000Z', position: 'a0' })
    fireEvent.click(screen.getByRole('listitem', { name: 'Di chuyển thẻ Test Activity 019' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hiện chi tiết' }))
    expect(await screen.findByText(content)).toBeTruthy()
    expect(reads).toEqual([[], [activity]])
    expect(within(screen.getByRole('region', { name: 'Nhật ký hoạt động' })).getByText('Synthetic Actor')).toBeTruthy()
    expect(transport.mock.calls.filter(([path]) => path.endsWith('/move'))).toHaveLength(1)
    const moveCall = transport.mock.calls.find(([path, init]) => path === `/api/cards/${id}/move` && init.method === 'PATCH')!
    expect(new Headers(moveCall[1].headers).get('Authorization')).toBe('Bearer synthetic-move-token')
  })

  it.each([400, 403, 404, 409, 500, 503])('rolls back on HTTP %s and displays error without writing a log', async status => {
    const transport = vi.fn().mockImplementation(async () => json({ error: { code: 'SYNTHETIC_FAILURE', message: 'Move rejected' } }, status))
    vi.stubGlobal('fetch', withBoardReads(transport))
    await mountBoard()
    const before = structuredClone(board())
    await act(async () => { expect(await move()).toBe(false) })
    expect(board()).toEqual(before)
    expect(screen.getByText('Không thể lưu vị trí thẻ. Move rejected')).toBeTruthy()
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('rolls back a network failure and never automatically retries the write', async () => {
    const transport = vi.fn().mockRejectedValue(new TypeError('offline'))
    vi.stubGlobal('fetch', withBoardReads(transport))
    await mountBoard()
    await act(async () => { expect(await move()).toBe(false) })
    expect(board().lists[0].cards[0].id).toBe(id)
    expect(board().lists[1].cards).toEqual([])
    expect(screen.getByText(/Không xác nhận được lần di chuyển/)).toBeTruthy()
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('serializes moves and keeps concurrent title/deadline/label edits on rollback', async () => {
    const pending = deferred()
    vi.stubGlobal('fetch', withBoardReads(vi.fn().mockReturnValue(pending.promise)))
    await mountBoard()
    let request!: Promise<boolean>
    act(() => { request = move() })
    expect(screen.queryByRole('listitem', { name: 'Di chuyển thẻ Test Activity 019' })).toBeNull()
    expect(await boardMoveController.move(intentAt(board(), id, todo, 0)!)).toBe(false)
    useBoardStore.setState({ boards: [{ ...board(), lists: board().lists.map(list => ({ ...list, cards: list.cards.map(item => ({ ...item, title: 'New title', labelIds: [], dueDate: null })) })) }] })
    await act(async () => { pending.resolve(json({ error: { code: 'FAIL', message: 'Rejected' } }, 500)); await request })
    expect(board().lists[0].cards[0]).toMatchObject({ id, title: 'New title', labelIds: [], dueDate: null, position: 'a1' })
    expect(board().lists[1].cards).toEqual([])
  })

  it.each([{ id: other }, { listId: todo }, { position: null }])('rejects a malformed/wrong-card/wrong-list response and rolls back', async overrides => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ data: dto(overrides) })))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(false)
    expect(board().lists[0].cards[0].id).toBe(id)
    expect(boardMoveController.getState(board().id).message).toContain('Phản hồi di chuyển thẻ không hợp lệ')
  })

  it('sends the client-generated position for insertion between two cards', async () => {
    board().lists[1].cards = [{ id: other, title: 'Before', position: 'a0' }, { id: crypto.randomUUID(), title: 'After', position: 'a2' }]
    const transport = vi.fn().mockResolvedValue(json({ data: dto({ position: 'a1' }) }))
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move(1)).toBe(true)
    expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({ targetListId: doing, position: 'a1' })
    expect(board().lists[1].cards.map(item => item.position)).toEqual(['a0', 'a1', 'a2'])
  })

  it('fails safely when a cached neighbor has no API ordering key', async () => {
    board().lists[1].cards = [{ id: other, title: 'Legacy card' }]
    const transport = vi.fn()
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(false)
    expect(board().lists[0].cards[0].id).toBe(id)
    expect(boardMoveController.getState(board().id).message).toContain('Thiếu khóa thứ tự')
    expect(transport).not.toHaveBeenCalled()
  })

  it('uses client refresh and validates the retried PATCH response', async () => {
    const transport = vi.fn().mockResolvedValueOnce(json({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }, 401))
      .mockResolvedValueOnce(json({ data: { accessToken: 'synthetic-refreshed' } }))
      .mockResolvedValueOnce(json({ data: dto() }))
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(true)
    expect(transport.mock.calls.map(call => call[0])).toEqual([`/api/cards/${id}/move`, '/api/auth/refresh', `/api/cards/${id}/move`])
    expect(new Headers(transport.mock.calls[2][1].headers).get('Authorization')).toBe('Bearer synthetic-refreshed')
  })

  it.each(['0', 'a!', 'b0', ' a0', 'a0 '])('refuses invalid cached neighbor key %j without inventing a replacement', async position => {
    board().lists[1].cards = [{ id: other, title: 'Legacy neighbor', position }]
    const before = structuredClone(board())
    const transport = vi.fn()
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(false)
    expect(board()).toEqual(before)
    expect(boardMoveController.getState(board().id).message).toContain('Khóa thứ tự của thẻ bên cạnh không hợp lệ')
    expect(transport).not.toHaveBeenCalled()
  })

  it('moves a legacy Card without its own key into an empty List using client allocation', async () => {
    delete board().lists[0].cards[0].position
    const transport = vi.fn().mockResolvedValue(json({ data: dto() }))
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(true)
    expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({ targetListId: doing, position: 'a0' })
    expect(card().position).toBe('a0')
  })

  it('refuses reversed neighbor boundaries without deleting cached Cards', async () => {
    board().lists[1].cards = [{ id: other, title: 'Before', position: 'a2' }, { id: crypto.randomUUID(), title: 'After', position: 'a0' }]
    const before = structuredClone(board())
    const transport = vi.fn()
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move(1)).toBe(false)
    expect(board()).toEqual(before)
    expect(transport).not.toHaveBeenCalled()
    expect(boardMoveController.getState(board().id).message).toContain('Thứ tự thẻ không khớp')
  })

  it('saves the fractional key generated before a0 and accepts it in the API response', async () => {
    board().lists[1].cards = [{ id: other, title: 'Minimum', position: 'a0' }]
    const transport = vi.fn().mockResolvedValue(json({ data: dto({ position: 'Zz' }) }))
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(true)
    expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({ targetListId: doing, position: 'Zz' })
    expect(card().position).toBe('Zz')
  })

  it('rolls back on final 401 even when shared unauthorized handling logs the actor out', async () => {
    useAuthStore.setState({ user: { id: other, name: 'Synthetic Actor', email: 'synthetic@example.invalid' } })
    const transport = vi.fn().mockResolvedValue(json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in again' } }, 401))
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(false)
    expect(board().lists[0].cards[0].id).toBe(id)
    expect(board().lists[1].cards).toEqual([])
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(boardMoveController.getState(board().id).message).toContain('Sign in again')
  })

  it('rolls back aborts on unmount even if the simulated transport returns late', async () => {
    const pending = deferred()
    const transport = vi.fn().mockReturnValue(pending.promise)
    vi.stubGlobal('fetch', withBoardReads(transport))
    const view = await mountBoard()
    let request!: Promise<boolean>
    act(() => { request = move() })
    view.unmount()
    const moveCall = transport.mock.calls.find(([path, init]) => path === `/api/cards/${id}/move` && init.method === 'PATCH')!
    expect(moveCall[1].signal.aborted).toBe(true)
    pending.resolve(json({ data: dto() }))
    expect(await request).toBe(false)
    expect(board().lists[0].cards[0]).toMatchObject({ id, position: 'a1' })
    expect(board().lists[1].cards).toEqual([])
  })

  it.each(['Observer', undefined] as const)('blocks role %s without a request', async role => {
    useBoardStore.setState({ boards: [{ ...board(), role }] })
    const transport = vi.fn()
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    expect(await move()).toBe(false)
    expect(transport).not.toHaveBeenCalled()
  })

  it('does not run the writer in mock mode', () => {
    vi.mocked(dataMode.isMockMode).mockReturnValue(true)
    expect(cardMoveWriter.enabled()).toBe(false)
  })

  it('BDD: reorders in the same List with one PATCH and retains order after cache rehydration', async () => {
    useBoardStore.setState({ boards: [{ ...board(), lists: board().lists.map(list => list.id !== todo ? list : {
      ...list, cards: [{ id: other, title: 'First', position: 'a0' }, ...list.cards],
    }) }] })
    const transport = vi.fn(async (_path: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      expect(body).toEqual({ targetListId: todo, position: 'a2' })
      return json({ data: dto({ id: other, listId: todo, position: body.position }) })
    })
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    // Move the first Card to the end; only that Card changes its key.
    expect(await boardMoveController.move(intentAt(board(), other, todo, 1)!)).toBe(true)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(transport.mock.calls[0][0]).toBe(`/api/cards/${other}/move`)
    expect(card().position).toBe('a1')
    const cached = structuredClone(board())
    // Persist deliberately reversed arrays: hydration must use keys, not array order.
    cached.lists[0].cards.reverse()
    const storage = useBoardStore.persist.getOptions().storage!
    const name = useBoardStore.persist.getOptions().name!
    await storage.setItem(name, { version: 0, state: { boards: [cached] } })
    await useBoardStore.persist.rehydrate()
    expect(board().lists[0].cards.map(item => item.id)).toEqual([id, other])
    expect(board().lists[0].cards.map(item => item.position)).toEqual(['a1', 'a2'])
  })

  it('BDD: saves a position longer than 10,000 characters in a single write', async () => {
    const prefix = 'a0' + '0'.repeat(10000)
    board().lists[1].cards = [{ id: other, title: 'Before', position: prefix + '1' },
      { id: crypto.randomUUID(), title: 'After', position: prefix + '2' }]
    const transport = vi.fn(async (_path: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      expect(body.position.length).toBeGreaterThan(10000)
      expect(body.position > prefix + '1' && body.position < prefix + '2').toBe(true)
      expect(Object.keys(body).sort()).toEqual(['position', 'targetListId'])
      return json({ data: dto({ position: body.position }) })
    })
    vi.stubGlobal('fetch', withBoardReads(transport))
    await boardMoveController.open(board().id)
    const pending = move(1)
    // Position and order both change before the HTTP response.
    expect(board().lists[1].cards[1].id).toBe(id)
    expect(card().position!.length).toBeGreaterThan(10000)
    expect(await pending).toBe(true)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(board().lists[1].cards[0].position).toBe(prefix + '1')
    expect(board().lists[1].cards[2].position).toBe(prefix + '2')
  })
})
