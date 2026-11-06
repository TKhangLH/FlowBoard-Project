// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { Board } from '../types/board.types'
import * as dataMode from '../../../dataMode'
import { dueDateData } from './dueDateData'
import { dueDateCardSchema } from './dueDateApi'
import { CardDueDate } from './CardDueDate'
import { parseDueDate } from './dueDate'
import { mockApiRequest } from '../../../mock/mockApi'

const id = '11111111-1111-4111-8111-111111111111'
const listId = '22222222-2222-4222-8222-222222222222'
const doneId = '33333333-3333-4333-8333-333333333333'
const input = { date: '2026-12-30', time: '17:00' }
const saved = '2026-12-01T00:00:00.000Z'
const initial = (): Board => ({ id: 'board', workspaceId: 'synthetic', name: 'Synthetic', role: 'Member', lists: [
  { id: listId, title: 'Doing', cards: [{ id, title: 'Alpha', labelIds: ['bug'], dueDate: saved }] },
  { id: doneId, title: 'Done', cards: [] },
] })
const board = () => useBoardStore.getState().boards[0]
const card = () => board().lists.flatMap(list => list.cards).find(item => item.id === id)!
const response = (dueDate: string | null, extra = {}) => new Response(JSON.stringify({ data: {
  id, listId, title: 'Old server title', position: 'a0', dueDate, createdAt: saved, updatedAt: saved, ...extra,
} }), { status: 200 })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function Live() {
  const current = useBoardStore(state => state.boards[0])
  return <CardDueDate board={current} card={current.lists.flatMap(list => list.cards).find(item => item.id === id)!} />
}
beforeEach(() => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: { id: 'synthetic', email: 'synthetic@example.test', name: 'Synthetic' }, token: 'synthetic-token', isAuthenticated: true })
  useBoardStore.setState({ boards: [initial()], currentBoardId: 'board' })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('PBI-017 integrated data boundary (simulated HTTP, no real backend)', () => {
  it('waits for the server, blocks duplicate save/remove, preserves concurrent labels/title/DnD and sends null', async () => {
    const pending = deferred<Response>()
    const transport = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(response(null, { listId: doneId }))
    vi.stubGlobal('fetch', transport)
    const task = dueDateData.save('board', id, input)
    expect(card().dueDate).toBe(saved)
    expect(await dueDateData.remove('board', id)).toMatchObject({ success: false, code: 'PENDING' })
    expect(transport).toHaveBeenCalledTimes(1)
    useBoardStore.setState({ boards: [{ ...board(), lists: [
      { ...board().lists[0], cards: [] },
      { ...board().lists[1], cards: [{ ...card(), title: 'Latest', labelIds: ['bug', 'new'] }] },
    ] }] })
    pending.resolve(response(parseDueDate(input)))
    expect(await task).toEqual({ success: true })
    expect(board().lists[0].cards).toEqual([])
    expect(card()).toMatchObject({ dueDate: parseDueDate(input), title: 'Latest', labelIds: ['bug', 'new'], dueDateUnsaved: false })
    expect(await dueDateData.remove('board', id)).toEqual({ success: true })
    expect(card().dueDate).toBeNull()
    expect(JSON.parse(transport.mock.calls[1][1].body)).toEqual({ dueDate: null })
  })

  it.each([400, 403, 404, 500, 503])('keeps saved state on HTTP %s and permits retry', async status => {
    const transport = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'SYNTHETIC_FAILURE', message: 'Try again' } }), { status }))
      .mockResolvedValueOnce(response(parseDueDate(input)))
    vi.stubGlobal('fetch', transport)
    const before = board()
    expect(await dueDateData.save('board', id, input)).toMatchObject({ success: false, code: 'SYNTHETIC_FAILURE', error: 'Try again' })
    expect(board()).toBe(before)
    expect(await dueDateData.save('board', id, input)).toEqual({ success: true })
  })

  it.each(['network', 'malformed', 'wrong card', 'wrong board'])('does not save locally for %s responses', async failure => {
    const transport = vi.fn()
    if (failure === 'network') transport.mockRejectedValue(new TypeError('offline'))
    else if (failure === 'malformed') transport.mockResolvedValue(new Response('{}'))
    else transport.mockResolvedValue(response(null, failure === 'wrong card' ? { id: doneId } : { listId: '44444444-4444-4444-8444-444444444444' }))
    vi.stubGlobal('fetch', transport)
    const before = board()
    expect(await dueDateData.remove('board', id)).toMatchObject({ success: false })
    expect(board()).toBe(before)
  })

  it.each(['board', 'session', 'card removed', 'permission'])('discards late success after %s changes, even when restored', async kind => {
    const pending = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(pending.promise))
    const task = dueDateData.save('board', id, input)
    const original = board()
    if (kind === 'board') {
      useBoardStore.setState({ currentBoardId: 'other' }); useBoardStore.setState({ currentBoardId: 'board' })
    } else if (kind === 'session') {
      const session = useAuthStore.getState()
      useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
      useAuthStore.setState(session)
    } else {
      useBoardStore.setState({ boards: [kind === 'permission' ? { ...original, role: 'Observer' } : { ...original, lists: [] }] })
      useBoardStore.setState({ boards: [original] })
    }
    pending.resolve(response(parseDueDate(input)))
    expect(await task).toMatchObject({ success: false })
    expect(card().dueDate).toBe(saved)
  })

  it.each([true, false])('does not refresh/retry or mutate the new session after stale %s response', async refresh => {
    const delayed = deferred<Response>()
    const transport = refresh
      ? vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }), { status: 401 })).mockReturnValueOnce(delayed.promise)
      : vi.fn().mockReturnValueOnce(delayed.promise)
    vi.stubGlobal('fetch', transport)
    const task = dueDateData.remove('board', id)
    if (refresh) await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2))
    useAuthStore.setState({ token: 'new-session-token', user: { id: 'new-user', email: 'new@example.test', name: 'New' } })
    delayed.resolve(refresh ? new Response(JSON.stringify({ data: { accessToken: 'old-refresh-token' } }))
      : new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Old failure' } }), { status: 401 }))
    expect(await task).toMatchObject({ success: false, code: 'SESSION_CHANGED' })
    expect(useAuthStore.getState().token).toBe('new-session-token')
    expect(transport).toHaveBeenCalledTimes(refresh ? 2 : 1)
  })

  it('mock mode goes through the same client and emits a valid CardDto', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    expect(await dueDateData.save('board', id, input)).toEqual({ success: true })
    expect(card()).toMatchObject({ dueDate: parseDueDate(input), dueDateUnsaved: false })
    const result = await mockApiRequest(`/api/cards/${id}/due-date`, { method: 'PATCH', headers: { Authorization: 'Bearer synthetic' }, body: JSON.stringify({ dueDate: null }) })
    expect(dueDateCardSchema.parse((await result.json()).data)).toMatchObject({ id, dueDate: null, isOverdue: false })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('supports demo ID aliases only in mock mode with a contract-valid response', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    useBoardStore.setState({ boards: [{ ...initial(), lists: [{ id: 'demo-list', title: 'Doing', cards: [{ id: 'demo-card', title: 'Demo' }] }] }] })
    expect(await dueDateData.save('board', 'demo-card', input)).toEqual({ success: true })
    expect(board().lists[0].cards[0].dueDate).toBe(parseDueDate(input))
  })

  it.each(['Observer', undefined])('blocks save/remove before transport for role %s', async role => {
    const transport = vi.fn()
    vi.stubGlobal('fetch', transport)
    useBoardStore.setState({ boards: [{ ...initial(), role: role as Board['role'] }] })
    const before = board()
    expect(await dueDateData.save('board', id, input)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(await dueDateData.remove('board', id)).toMatchObject({ success: false, code: 'FORBIDDEN' })
    expect(board()).toBe(before)
    expect(transport).not.toHaveBeenCalled()
  })

  it('UI retains draft after failure, shows code/message, disables controls and retries successfully', async () => {
    const pending = deferred<Response>()
    const transport = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(response(parseDueDate(input)))
    vi.stubGlobal('fetch', transport)
    render(<Live />)
    fireEvent.click(screen.getByRole('button', { name: 'Ngày hết hạn' }))
    fireEvent.change(screen.getByLabelText('Ngày', { exact: true }), { target: { value: input.date } })
    fireEvent.change(screen.getByLabelText('Giờ', { exact: true }), { target: { value: input.time } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    expect((screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.submit(screen.getByRole('button', { name: 'Lưu' }).closest('form')!)
    expect(transport).toHaveBeenCalledTimes(1)
    await act(async () => pending.resolve(new Response(JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Retry me' } }), { status: 503 })))
    expect(screen.getByRole('alert').textContent).toBe('Retry me')
    expect(screen.getByRole('alert').getAttribute('data-error-code')).toBe('SERVICE_UNAVAILABLE')
    expect((screen.getByLabelText('Ngày', { exact: true }) as HTMLInputElement).value).toBe(input.date)
    expect(card().dueDate).toBe(saved)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Lưu' })) })
    expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull()
    expect(card().dueDate).toBe(parseDueDate(input))
  })
})
