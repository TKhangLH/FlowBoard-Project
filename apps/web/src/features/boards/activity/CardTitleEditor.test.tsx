// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { activityFixture } from '../../../mock/activityFixture'

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const listId = '11111111-1111-4111-8111-111111111111'
const title = 'Thiết kế giao diện Đăng nhập'
const newTitle = 'Thiết kế UI đăng nhập'
const now = '2026-01-01T10:15:00.000Z'
const dto = { id, listId, title: newTitle, position: 'a0', dueDate: null, createdAt: now, updatedAt: now }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const board = () => useBoardStore.getState().boards[0]
const card = () => board().lists[0].cards[0]
function Live() {
  const current = useBoardStore(state => state.boards[0])
  return <CardDetailsModal board={current} card={current.lists[0].cards[0]} onClose={() => {}} />
}
function edit(value = newTitle) {
  const input = screen.getByRole('textbox', { name: 'Tên thẻ' })
  fireEvent.change(input, { target: { value } })
  fireEvent.keyDown(input, { key: 'Enter' })
}
async function showActivityDetails() {
  fireEvent.click(await screen.findByRole('button', { name: 'Hiện chi tiết' }))
  await screen.findByText('Chưa có hoạt động.')
}
function transport(write: (init: RequestInit) => Promise<Response>, activities = () => activityFixture(id)) {
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === `/api/cards/${id}/checklists`) return json({ data: { checklists: [] } })
    if (path === `/api/cards/${id}/attachments`) return json({ data: { cardId: id, attachments: [], coverAttachment: null } })
    if (path === `/api/cards/${id}/activities?limit=100`) return json({ data: activities() })
    if (path === `/api/cards/${id}` || path === `/api/cards/${id}/due-date`) return write(init)
    throw new Error(`Unexpected request: ${path}`)
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
beforeEach(() => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: null, token: 'synthetic-title-token', isAuthenticated: true })
  useBoardStore.setState({ boards: [{ id: 'board', workspaceId: 'workspace', name: 'Board', role: 'Member', lists: [
    { id: listId, title: 'Cần làm', cards: [{ id, title, labelIds: ['bug'], dueDate: null }] },
  ] }] })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('Card Modal title and activity integration (simulated HTTP)', () => {
  it('renames through PATCH, keeps labels/deadline, recovers the server key and refetches historical activities', async () => {
    let saved = false
    const history = activityFixture(id).slice(3)
    const fetcher = transport(async init => {
      expect(init.method).toBe('PATCH')
      expect(JSON.parse(String(init.body))).toEqual({ title: newTitle })
      saved = true
      return json({ data: dto })
    }, () => saved ? history : [])
    render(<Live />)
    await showActivityDetails()
    expect(screen.queryByRole('button', { name: 'Thêm mô tả chi tiết hơn' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Thêm mô tả chi tiết hơn...' })).toBeTruthy()
    edit(` ${newTitle} `)
    await screen.findByText(history[0].content)
    expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: `Chi tiết thẻ: ${newTitle}` })).toBeTruthy()
    expect((screen.getByRole('textbox', { name: 'Tên thẻ' }) as HTMLInputElement).value).toBe(newTitle)
    expect(card()).toEqual({ id, title: newTitle, position: 'a0', labelIds: ['bug'], dueDate: null, coverAttachment: null })
    expect(screen.getByText(history[1].content)).toBeTruthy()
    expect(fetcher.mock.calls.filter(([path]) => path.includes('/activities'))).toHaveLength(2)
    expect(fetcher.mock.calls.filter(([, init]) => init.method === 'PATCH')).toHaveLength(1)
  })

  it.each([400, 403, 500])('retains draft and store on HTTP %s; retry reads logs only after success', async status => {
    const write = vi.fn().mockResolvedValueOnce(json({ error: { code: 'FAIL', message: 'Không lưu được tên.' } }, status))
      .mockResolvedValueOnce(json({ data: dto }))
    const fetcher = transport(write, () => [])
    render(<Live />)
    await showActivityDetails()
    edit()
    expect((await screen.findByRole('alert')).textContent).toBe('Không lưu được tên.')
    expect(card().title).toBe(title)
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe(newTitle)
    expect(fetcher.mock.calls.filter(([path]) => path.includes('/activities'))).toHaveLength(1)
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Tên thẻ' }), { key: 'Enter' })
    await waitFor(() => expect(card().title).toBe(newTitle))
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('rejects blank input and cancellation without PATCH or local log generation', async () => {
    const write = vi.fn()
    transport(write, () => [])
    render(<Live />)
    await showActivityDetails()
    edit('   ')
    expect(screen.getByRole('alert')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Tên thẻ' }), { key: 'Escape' })
    expect(write).not.toHaveBeenCalled()
    expect(card().title).toBe(title)
  })

  it.each([{ id: listId }, { position: '1' }, { listId: id }, { title: 'Wrong title' }])('rejects invalid rename response %j', async overrides => {
    transport(async () => json({ data: { ...dto, ...overrides } }), () => [])
    render(<Live />)
    await showActivityDetails()
    edit()
    await screen.findByRole('alert')
    expect(card().title).toBe(title)
  })

  it('locks double submits and preserves concurrent field edits', async () => {
    let finish!: (response: Response) => void
    const write = vi.fn(() => new Promise<Response>(resolve => { finish = resolve }))
    transport(write, () => [])
    render(<Live />)
    await showActivityDetails()
    edit()
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Tên thẻ' }), { key: 'Enter' })
    expect(write).toHaveBeenCalledTimes(1)
    act(() => useBoardStore.setState({ boards: [{ ...board(), lists: [{ ...board().lists[0], cards: [{ ...card(), labelIds: [], dueDate: '2026-12-31T00:00:00.000Z' }] }] }] }))
    await act(async () => { finish(json({ data: dto })) })
    expect(card()).toMatchObject({ title: newTitle, labelIds: [], dueDate: '2026-12-31T00:00:00.000Z' })
  })

  it('rejects an obsolete auth response without changing cached Card', async () => {
    let finish!: (response: Response) => void
    transport(() => new Promise<Response>(resolve => { finish = resolve }), () => [])
    render(<Live />)
    await showActivityDetails()
    edit()
    act(() => useAuthStore.setState({ token: 'different-synthetic-session' }))
    await act(async () => { finish(json({ data: dto })) })
    expect(card().title).toBe(title)
  })

  it('updates activity in the open Modal after a due-date PATCH', async () => {
    let saved = false
    const history = activityFixture(id).slice(0, 1)
    transport(async init => {
      expect(JSON.parse(String(init.body))).toEqual({ dueDate: expect.any(String) })
      saved = true
      return json({ data: { ...dto, title, dueDate: '2026-12-30T17:00:00.000Z' } })
    }, () => saved ? history : [])
    render(<Live />)
    await showActivityDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Ngày hết hạn' }))
    fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-12-31' } })
    fireEvent.change(screen.getByLabelText('Giờ'), { target: { value: '00:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByText(history[0].content)).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Nhật ký hoạt động' })).getByText('Member User')).toBeTruthy()
  })

  it.each(['Observer', undefined] as const)('hides rename from role %s', async role => {
    useBoardStore.setState({ boards: [{ ...board(), role }] })
    transport(async () => json({ data: dto }), () => [])
    render(<Live />)
    await showActivityDetails()
    expect((screen.getByRole('textbox', { name: 'Tên thẻ' }) as HTMLInputElement).readOnly).toBe(true)
  })
})
