// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TableView } from './TableView'
import { getTablePreferences, putTablePreferences } from './tablePreferencesApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { TableCard } from './tableApi'
import { clearDebounceTimers, useViewPreferenceStore } from '../stores/useViewPreferenceStore'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
const response = (hiddenColumns: string[] = []) => Response.json({ data: { hiddenColumns } })
const user = (id: string) => ({ id, email: `${id}@example.test`, name: id })
const assignedCard: TableCard = {
  id: '00000000-0000-4000-8000-000000000001', title: 'Thẻ kiểm thử tùy chỉnh cột',
  listId: '00000000-0000-4000-8000-000000000002', listTitle: 'Cần làm', position: 'a0',
  dueDate: null, labels: [],
  assignees: [{ userId: '00000000-0000-4000-8000-000000000003', fullName: 'Người được gán tổng hợp' }],
}
function deferred() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>(res => { resolve = res })
  return { promise, resolve }
}
const header = (name: string) => screen.queryByRole('columnheader', { name })
async function open() {
  const button = screen.getByRole('button', { name: 'Tùy chỉnh cột' })
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(button)
}
function resetPreferences() {
  clearDebounceTimers()
  useViewPreferenceStore.setState({ preferences: {} })
  useViewPreferenceStore.persist.clearStorage()
}

beforeEach(() => {
  resetPreferences()
  vi.clearAllMocks()
  useAuthStore.setState({ user: user('actor-a'), token: 'synthetic-a', isAuthenticated: true })
})
afterEach(() => {
  cleanup()
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
  resetPreferences()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PBI-021 synthetic HTTP integration', () => {
  function transport(preferences: (path: string, init: RequestInit) => Promise<Response> = async () => response(), cards: TableCard[] = []) {
    const fetcher = vi.fn((path: string, init: RequestInit) => path.includes('/cards?')
      ? Promise.resolve(Response.json({ data: { cards, nextOffset: null } })) : preferences(path, init))
    vi.stubGlobal('fetch', fetcher)
    return fetcher
  }

  function preferencePuts(fetcher: ReturnType<typeof transport>, boardId = 'board-a') {
    return fetcher.mock.calls.filter(([path, init]) =>
      path === `/api/boards/${encodeURIComponent(boardId)}/table-view/preferences` && init.method === 'PUT')
  }

  it('ẩn Người được gán ở tiêu đề và hàng thẻ theo cấu hình đã lưu của Board đang mở', async () => {
    const fetcher = transport(async () => response(['assignees']), [assignedCard])
    render(<TableView boardId="board-a" />)
    const title = await screen.findByText(assignedCard.title)
    await waitFor(() => expect(header('Người được gán')).toBeNull())
    const row = within(title.closest('tr')!)
    expect(row.queryByRole('cell', { name: 'Người được gán tổng hợp' })).toBeNull()
    expect(row.getAllByRole('cell')).toHaveLength(4)
    expect(row.getByRole('cell', { name: assignedCard.title })).toBeTruthy()
    expect(header('Tên thẻ')).toBeTruthy()
    const gets = fetcher.mock.calls.filter(([path, init]) => path.endsWith('/table-view/preferences') && init.method === 'GET')
    expect(gets).toHaveLength(1)
    expect(gets[0][0]).toBe('/api/boards/board-a/table-view/preferences')
  })

  it('hiện tất cả cột hiện có khi chưa ẩn cột nào trong cấu hình đã tải', async () => {
    transport(async () => response([]), [assignedCard])
    render(<TableView boardId="board-a" />)
    const title = await screen.findByText(assignedCard.title)
    await open()
    expect(screen.getAllByRole('columnheader').map(cell => cell.textContent))
      .toEqual(['Tên thẻ', 'List', 'Người được gán', 'Hạn chót', 'Nhãn'])
    const row = within(title.closest('tr')!)
    expect(row.getAllByRole('cell')).toHaveLength(5)
    expect(row.getByRole('cell', { name: /Người được gán tổng hợp/ })).toBeTruthy()
    // Description preferences exist, but the TableCard data/column does not.
    expect(header('Mô tả')).toBeNull()
    expect(screen.getByText('Mô tả chưa có dữ liệu trong Table View.')).toBeTruthy()
  })

  it('chỉ ẩn Người được gán khỏi tiêu đề và hàng thẻ sau khi Áp dụng lưu thành công', async () => {
    const pending = deferred()
    const fetcher = transport(async (_path, init) => init.method === 'PUT' ? pending.promise : response([]), [assignedCard])
    render(<TableView boardId="board-a" />)
    const title = await screen.findByText(assignedCard.title)
    await open()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Người được gán' }))
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    const puts = () => preferencePuts(fetcher)
    expect(puts()).toHaveLength(1)
    expect(puts()[0][0]).toBe('/api/boards/board-a/table-view/preferences')
    expect(JSON.parse(puts()[0][1].body as string)).toEqual({ hiddenColumns: ['assignees'] })
    expect(header('Người được gán')).toBeTruthy()
    expect(within(title.closest('tr')!).getByRole('cell', { name: /Người được gán tổng hợp/ })).toBeTruthy()
    await act(async () => pending.resolve(response(['assignees'])))
    expect(header('Người được gán')).toBeNull()
    const row = within(title.closest('tr')!)
    expect(row.queryByRole('cell', { name: 'Người được gán tổng hợp' })).toBeNull()
    expect(row.getAllByRole('cell')).toHaveLength(4)
    expect(header('Tên thẻ')).toBeTruthy()
    expect(row.getByRole('cell', { name: assignedCard.title })).toBeTruthy()
    expect(puts()).toHaveLength(1)
  })

  it('loads once in StrictMode, edits only draft, and applies the PUT response rather than the draft', async () => {
    const pending = deferred()
    const fetcher = transport(async (_path, init) => init.method === 'PUT' ? pending.promise : response())
    render(<StrictMode><TableView boardId="board-a" /></StrictMode>)
    await open()
    expect(fetcher.mock.calls.filter(([path]) => path.endsWith('/preferences'))).toHaveLength(1)
    const name = screen.getByRole('checkbox', { name: /Tên thẻ/ }) as HTMLInputElement
    expect(name.checked).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Người được gán' }))
    expect((screen.getByRole('checkbox', { name: 'Người được gán' }) as HTMLInputElement).checked).toBe(false)
    expect(preferencePuts(fetcher)).toHaveLength(0)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mô tả' }))
    expect(header('Người được gán')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    expect(header('Người được gán')).toBeTruthy()
    expect(preferencePuts(fetcher)[0]?.[1].body)
      .toBe(JSON.stringify({ hiddenColumns: ['assignees', 'description'] }))
    await act(async () => pending.resolve(response(['dueDate'])))
    expect(header('Người được gán')).toBeTruthy()
    expect(header('Hạn chót')).toBeNull()
    expect(header('Tên thẻ')).toBeTruthy()
    expect(header('List')).toBeTruthy()
    expect(header('Nhãn')).toBeTruthy()
  })

  it.each([400, 403, 404, 500, 503, 'network', 'malformed'])('keeps the table and draft on save error %s, then allows retry', async failure => {
    let fail = true
    transport(async (_path, init) => {
      if (init.method !== 'PUT' || !fail) return response()
      if (failure === 'network') throw new TypeError('Synthetic network failure')
      if (failure === 'malformed') return Response.json({ hiddenColumns: [] })
      return Response.json({ error: { message: 'Synthetic failure' } }, { status: failure as number })
    })
    render(<TableView boardId="board-a" />)
    await open()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hạn chót' }))
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    await screen.findByText('Không thể lưu tùy chỉnh. Vui lòng thử lại sau.')
    expect(header('Hạn chót')).toBeTruthy()
    expect((screen.getByRole('checkbox', { name: 'Hạn chót' }) as HTMLInputElement).checked).toBe(false)
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(header('Hạn chót')).toBeTruthy()
  })

  it('cancels the draft and sends [] when showing all columns', async () => {
    const fetcher = transport(async (_path, init) => init.method === 'GET' ? response(['assignees']) : response())
    render(<TableView boardId="board-a" />)
    await open()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Người được gán' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    expect(header('Người được gán')).toBeNull()
    await open()
    expect((screen.getByRole('checkbox', { name: 'Người được gán' }) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Người được gán' }))
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    await waitFor(() => expect(header('Người được gán')).toBeTruthy())
    expect(preferencePuts(fetcher)[0]?.[1].body).toBe('{"hiddenColumns":[]}')
  })

  it('reloads from GET on remount and isolates Board/account preferences without a local cache', async () => {
    const saved = new Map<string, string[]>()
    transport(async (path, init) => {
      const key = `${new Headers(init.headers).get('Authorization')}:${path}`
      if (init.method === 'PUT') saved.set(key, JSON.parse(init.body as string).hiddenColumns)
      return response(saved.get(key) ?? [])
    })
    let view = render(<TableView boardId="board-a" />)
    await open()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Người được gán' }))
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    await waitFor(() => expect(header('Người được gán')).toBeNull())
    view.unmount()
    view = render(<TableView boardId="board-a" />)
    await waitFor(() => expect(header('Người được gán')).toBeNull())
    view.rerender(<TableView boardId="board-b" />)
    await open()
    expect(header('Người được gán')).toBeTruthy()
    view.rerender(<TableView boardId="board-a" />)
    await waitFor(() => expect(header('Người được gán')).toBeNull())
    act(() => useAuthStore.setState({ user: user('actor-b'), token: 'synthetic-b' }))
    await open()
    expect(header('Người được gán')).toBeTruthy()
    act(() => useAuthStore.setState({ user: user('actor-a'), token: 'synthetic-a' }))
    await waitFor(() => expect(header('Người được gán')).toBeNull())
  })

  it.each(['GET', 'PUT'].flatMap(method => ['Board', 'account'].map(scope => [method, scope])))('ignores late %s responses after %s changes', async (method, scope) => {
    const pending = deferred()
    let firstSession = true
    transport(async (_path, init) => firstSession && init.method === method ? pending.promise : response())
    const view = render(<TableView boardId="board-a" />)
    if (method === 'PUT') {
      await open()
      fireEvent.click(screen.getByRole('checkbox', { name: 'Hạn chót' }))
      fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    }
    firstSession = false
    if (scope === 'Board') view.rerender(<TableView boardId="board-b" />)
    else act(() => useAuthStore.setState({ user: user('actor-b'), token: 'synthetic-b' }))
    await open()
    await act(async () => pending.resolve(response(['dueDate'])))
    expect(header('Hạn chót')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('prevents hiding the required title and displays the BDD message while optional columns can all be hidden', async () => {
    const fetcher = transport(async (_path, init) => init.method === 'PUT' ? response(['assignees', 'description', 'dueDate']) : response())
    render(<TableView boardId="board-a" />)
    await open()
    for (const label of ['Người được gán', 'Mô tả', 'Hạn chót']) fireEvent.click(screen.getByRole('checkbox', { name: label }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Tên thẻ/ }))
    expect((screen.getByRole('checkbox', { name: /Tên thẻ/ }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('alert').textContent).toBe('Phải có ít nhất một cột hiển thị trong Table View')
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    await waitFor(() => expect(header('Hạn chót')).toBeNull())
    expect(header('Tên thẻ')).toBeTruthy()
    expect(JSON.parse(preferencePuts(fetcher)[0][1].body as string))
      .toEqual({ hiddenColumns: ['assignees', 'description', 'dueDate'] })
  })

  it('reports GET failure and retries without allowing an overwrite before loading', async () => {
    let fail = true
    transport(async () => fail ? new Response(null, { status: 503 }) : response(['dueDate']))
    render(<TableView boardId="board-a" />)
    await screen.findByRole('alert')
    expect((screen.getByRole('button', { name: 'Tùy chỉnh cột' }) as HTMLButtonElement).disabled).toBe(true)
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại tùy chỉnh' }))
    await waitFor(() => expect(header('Hạn chót')).toBeNull())
  })

  it('encodes Board IDs, uses Bearer, deduplicates PUT, and rejects unknown IDs or response shapes', async () => {
    const fetcher = transport()
    await putTablePreferences('board/id', ['assignees', 'assignees', 'description', 'dueDate'])
    const [path, init] = preferencePuts(fetcher, 'board/id')[0]
    expect(path).toBe('/api/boards/board%2Fid/table-view/preferences')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer synthetic-a')
    expect(init.body).toBe('{"hiddenColumns":["assignees","description","dueDate"]}')
    // Runtime validation protects callers outside TypeScript too.
    expect(() => putTablePreferences('a', ['title'] as never)).toThrow()
    for (const invalid of [{ hiddenColumns: [] }, { data: { hiddenColumns: ['list'] } }, { data: { hiddenColumns: ['dueDate', 'dueDate'] } }]) {
      fetcher.mockResolvedValueOnce(Response.json(invalid))
      await expect(getTablePreferences('a')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    }
  })
})
