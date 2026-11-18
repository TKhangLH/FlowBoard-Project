// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../api'
import { TableView } from './TableView'
import { KanbanBoard } from '../components/KanbanBoard'
import { formatDueDate } from '../due-date/dueDate'
import { useBoardStore } from '../stores/useBoardStore'
import { useViewPreferenceStore } from '../stores/useViewPreferenceStore'
import type { TableCard } from './tableApi'

// These PBI-020 tests isolate card pagination/rendering; preferences have their own integration suite.
vi.mock('./TablePreferences', () => ({ TablePreferences: () => null }))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const card = (n: number, extra: Partial<TableCard> = {}): TableCard => ({
  id: id(n), title: `Thẻ ${n}`, listId: id(100), listTitle: 'Cần làm', position: 'a0',
  dueDate: null, assignees: [], labels: [], ...extra,
})
const page = (cards: TableCard[], nextOffset: number | null = null) => ({ data: { cards, nextOffset } })
function expectCardRequest(path: string, boardId: string, query: Record<string, string>) {
  const url = new URL(path, 'http://localhost')
  expect(url.pathname).toBe(`/api/boards/${boardId}/cards`)
  expect(Object.fromEntries(url.searchParams)).toEqual({ limit: '50', archived: 'false', ...query })
}
function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<unknown>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); useViewPreferenceStore.setState({ preferences: {} }) })

describe('Table View', () => {
  it('renders five columns, full names, Kanban dates, label names/colors and empty cells', async () => {
    const dueDate = '2026-12-31T10:00:00.000Z'
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1, { dueDate,
      assignees: [{ userId: id(201), fullName: 'Nguyễn Văn A' }, { userId: id(202), fullName: 'Trần B' }],
      labels: [{ id: id(301), name: 'Ưu tiên', color: '#ff0000' }],
    }), card(2, { listTitle: '' })]))
    render(<TableView boardId="board-a" />)
    await screen.findByText('Thẻ 1')
    expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Tên thẻ', 'List', 'Người được gán', 'Hạn chót', 'Nhãn'])
    const row = screen.getByText('Thẻ 1').closest('tr')!
    expect(row.textContent).toContain('Cần làm')
    expect(row.textContent).toContain('Nguyễn Văn A')
    expect(row.textContent).toContain('Trần B')
    expect(row.textContent).toContain(formatDueDate(dueDate))
    expect(screen.getByText('Ưu tiên').getAttribute('data-label-color')).toBe('#ff0000')
    expect(screen.getByText('Ưu tiên').style.backgroundColor).toBe('rgb(255, 0, 0)')
    expect(within(screen.getByText('Thẻ 2').closest('tr')!).getAllByText('—')).toHaveLength(4)
    expect(screen.queryByRole('button', { name: 'Tải thêm' })).toBeNull()
  })

  it('falls back to client-side local labels when server returns empty labels', async () => {
    useBoardStore.setState({
      boards: [
        {
          id: 'board-local-labels',
          name: 'Board Local',
          workspaceId: 'ws-1',
          labels: [
            { id: id(501), name: 'uqe', color: 'red' },
          ],
          lists: [
            {
              id: id(601),
              title: 'To Do',
              cards: [
                {
                  id: id(1),
                  title: '123',
                  position: 'a0',
                  labelIds: [id(501)],
                },
              ],
            },
          ],
        },
      ],
    })

    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([
      card(1, { title: '123', labels: [] }),
    ]))

    render(<TableView boardId="board-local-labels" />)
    await screen.findByText('123')

    const labelBadge = within(screen.getByRole('table')).getByText('uqe')
    expect(labelBadge).toBeTruthy()
    expect(labelBadge.getAttribute('data-label-color')).toBe('red')
  })

  it('preserves the entire long title and provides a focusable horizontal scroll region', async () => {
    const title = 'Tiêu đề rất dài '.repeat(30)
    vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1, { title })]))
    render(<TableView boardId="board-a" />)
    const text = await screen.findByTitle(title.trim())
    expect(text.getAttribute('title')).toBe(title)
    expect(text.className).toBe('table-card-title')
    expect(text.tabIndex).toBe(0)
    const region = screen.getByRole('region', { name: /cuộn ngang/ })
    expect(region.className).toBe('table-scroll')
    expect(region.tabIndex).toBe(0)
  })

  it('uses nextOffset verbatim, keeps API order and every row, blocks repeated clicks and deduplicates IDs', async () => {
    const pending = deferred()
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(3), card(1)], 73)).mockReturnValueOnce(pending.promise)
    render(<StrictMode><TableView boardId="board-a" /></StrictMode>)
    await screen.findByText('Thẻ 1')
    const more = screen.getByRole('button', { name: 'Tải thêm' })
    fireEvent.click(more); fireEvent.click(more)
    expect((more as HTMLButtonElement).disabled).toBe(true)
    expect(request).toHaveBeenCalledTimes(2)
    request.mock.calls.forEach(([path], index) => expectCardRequest(path, 'board-a', { offset: ['0', '73'][index] }))
    const incoming = Array.from({ length: 55 }, (_, n) => card(n + 4))
    await act(async () => pending.resolve(page([card(1), ...incoming, card(4)])))
    expect(screen.getAllByRole('row')).toHaveLength(58)
    expect(screen.getAllByRole('row').slice(1, 4).map(row => row.firstChild?.textContent)).toEqual(['Thẻ 3', 'Thẻ 1', 'Thẻ 4'])
    expect(screen.queryByRole('button', { name: /Tải thêm|Thử lại/ })).toBeNull()
  })

  it('keeps rows on load-more failure and retries the same server offset', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)], 91))
      .mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(page([card(2)]))
    render(<TableView boardId="board-a" />)
    await screen.findByText('Thẻ 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    await screen.findByRole('alert')
    expect(screen.getByText('Thẻ 1')).toBeTruthy()
    expect(screen.queryByText('Không có thẻ nào để hiển thị')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await screen.findByText('Thẻ 2')
    expect(request.mock.calls.slice(1)).toHaveLength(2)
    request.mock.calls.slice(1).forEach(([path]) => expectCardRequest(path, 'board-a', { offset: '91' }))
  })

  it('distinguishes loading, initial error/retry and an empty Board', async () => {
    const pending = deferred()
    const request = vi.spyOn(api, 'apiRequest').mockReturnValueOnce(pending.promise).mockResolvedValueOnce(page([]))
    render(<TableView boardId="board-a" />)
    expect(screen.getByText('Đang tải thẻ…')).toBeTruthy()
    expect(screen.queryByText('Không có thẻ nào để hiển thị')).toBeNull()
    await act(async () => pending.reject(new Error('network')))
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByText('Đang tải thẻ…')).toBeNull()
    expect(screen.queryByText('Không có thẻ nào để hiển thị')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await screen.findByText('Không có thẻ nào để hiển thị')
    expectCardRequest(request.mock.calls[1][0], 'board-a', { offset: '0' })
    expect(screen.queryByRole('button', { name: /Tải thêm|Thử lại/ })).toBeNull()
  })

  it.each(['success', 'error'])('clears rows and offset and ignores late Board A %s after switching to B', async result => {
    const late = deferred()
    const next = deferred()
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce(page([card(1)], 88))
      .mockReturnValueOnce(late.promise).mockReturnValueOnce(next.promise)
    const view = render(<TableView boardId="board-a" />)
    await screen.findByText('Thẻ 1')
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
    view.rerender(<TableView boardId="board-b" />)
    expect(screen.queryByText('Thẻ 1')).toBeNull()
    expect(screen.getByText('Đang tải thẻ…')).toBeTruthy()
    expectCardRequest(request.mock.calls[2][0], 'board-b', { offset: '0' })
    await act(async () => next.resolve(page([card(2)])))
    await act(async () => result === 'success' ? late.resolve(page([card(3)], 99)) : late.reject(new Error('late')))
    expect(screen.getByText('Thẻ 2')).toBeTruthy()
    expect(screen.queryByText('Thẻ 3')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: /Tải thêm|Thử lại/ })).toBeNull()
  })

  it('integrates into the open Board and supports keyboard view switching', async () => {
    const request = vi.spyOn(api, 'apiRequest').mockResolvedValue(page([card(1)]))
    render(<KanbanBoard board={{ id: 'open-board', name: 'Board', workspaceId: 'ws', lists: [] }} onBack={() => {}} />)
    expect(request).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Bảng' }), { key: 'ArrowRight' })
    await screen.findByText('Thẻ 1')
    expectCardRequest(request.mock.calls[0][0], 'open-board', { offset: '0' })
    expect(screen.getByRole('tab', { name: 'Bảng dữ liệu' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: 'Bảng' }))
    expect(screen.queryByRole('table')).toBeNull()
  })
})
