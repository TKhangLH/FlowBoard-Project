// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { BoardViewCacheProvider } from './BoardViewCache'
import { BOARD_DATA_FRESH_MS } from './boardViewCacheState'
import { BoardViews } from './table/BoardViews'
import * as tableApi from './table/tableApi'
import * as preferencesApi from './table/tablePreferencesApi'
import * as calendarApi from './calendar/calendarApi'
import * as viewConfigApi from './api/boardViewConfigApi'
import * as archiveApi from './archive/archiveApi'
import { useArchiveStore } from './archive/archiveStore'
import { useBoardStore } from './stores/useBoardStore'
import { useViewPreferenceStore } from './stores/useViewPreferenceStore'

const card = (title: string): tableApi.TableCard => ({
  id: title, title, listId: 'todo', listTitle: 'Cần làm', position: 'a0', dueDate: null, assignees: [], labels: [],
})

function views(boardId: string) {
  return <BoardViewCacheProvider><BoardViews boardId={boardId} avatarsFromCatalog>Kanban</BoardViews></BoardViewCacheProvider>
}

function openTab(name: string) {
  fireEvent.click(screen.getByRole('tab', { name }))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useViewPreferenceStore.setState({ preferences: {} })
  useBoardStore.setState({ boards: [] })
  useAuthStore.setState({ isAuthenticated: false })
})

it('restores loaded table pages and column settings across tabs and boards, isolated by session', async () => {
  vi.spyOn(viewConfigApi.boardViewConfigApi, 'saveViewConfig').mockResolvedValue(null)
  const rows = vi.spyOn(tableApi, 'getTableCards').mockImplementation(async (boardId, offset) => ({
    cards: [card(`${boardId} page ${offset}`)], nextOffset: offset === 0 ? 50 : null,
  }))
  const columns = vi.spyOn(preferencesApi, 'getTablePreferences').mockResolvedValue(['dueDate'])
  const view = render(views('table-A'))
  openTab('Bảng dữ liệu')
  await screen.findByText('table-A page 0')
  fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }))
  await screen.findByText('table-A page 50')

  openTab('Bảng')
  openTab('Bảng dữ liệu')
  expect(screen.getByText('table-A page 50')).toBeTruthy()
  expect(screen.queryByText('Đang tải tùy chỉnh cột…')).toBeNull()
  expect(screen.queryByRole('columnheader', { name: 'Hạn chót' })).toBeNull()
  expect(rows).toHaveBeenCalledTimes(2)
  expect(columns).toHaveBeenCalledTimes(1)

  view.rerender(views('table-B'))
  openTab('Bảng dữ liệu')
  await screen.findByText('table-B page 0')
  expect(screen.queryByText('table-A page 0')).toBeNull()
  view.rerender(views('table-A'))
  expect(screen.getByText('table-A page 50')).toBeTruthy()
  expect(rows).toHaveBeenCalledTimes(3)
  expect(columns).toHaveBeenCalledTimes(2)

  await act(async () => useAuthStore.setState({ isAuthenticated: true }))
  expect(screen.queryByText('table-A page 50')).toBeNull()
  expect(rows).toHaveBeenCalledTimes(4)
  expect(columns).toHaveBeenCalledTimes(3)
})

it('reuses a calendar range and refreshes it when shared Board cards change', async () => {
  vi.spyOn(viewConfigApi.boardViewConfigApi, 'saveViewConfig').mockResolvedValue(null)
  const range = vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValue([])
  const unscheduled = vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValue([card('Chưa có lịch')])
  const board = { id: 'calendar-A', name: 'Lịch thử', workspaceId: 'synthetic', role: 'Member' as const, lists: [] }
  useBoardStore.setState({ boards: [board] })
  render(views(board.id))
  await act(async () => {
    openTab('Lịch')
    await import('./calendar/CalendarView')
  })
  await screen.findByText('Chưa có lịch')

  openTab('Bảng')
  openTab('Lịch')
  expect(screen.getByText('Chưa có lịch')).toBeTruthy()
  expect(range).toHaveBeenCalledTimes(1)
  expect(unscheduled).toHaveBeenCalledTimes(1)

  unscheduled.mockResolvedValue([card('Thẻ cập nhật')])
  await act(async () => useBoardStore.setState({ boards: [{ ...board, lists: [{ id: 'todo', title: 'Cần làm', cards: [] }] }] }))
  expect(await screen.findByText('Thẻ cập nhật')).toBeTruthy()
  expect(range).toHaveBeenCalledTimes(2)
  expect(unscheduled).toHaveBeenCalledTimes(2)
})

it('keeps the last table rows visible while revalidating an expired result', async () => {
  const clock = vi.spyOn(Date, 'now')
  vi.spyOn(viewConfigApi.boardViewConfigApi, 'saveViewConfig').mockResolvedValue(null)
  vi.spyOn(preferencesApi, 'getTablePreferences').mockResolvedValue([])
  const rows = vi.spyOn(tableApi, 'getTableCards').mockResolvedValue({ cards: [card('Thẻ đã tải')], nextOffset: null })
  render(views('table-expired'))
  openTab('Bảng dữ liệu')
  await screen.findByText('Thẻ đã tải')
  openTab('Bảng')

  let finish!: (page: Awaited<ReturnType<typeof tableApi.getTableCards>>) => void
  rows.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const expiration = Date.now() + BOARD_DATA_FRESH_MS
  clock.mockImplementation(() => expiration)
  openTab('Bảng dữ liệu')
  expect(rows).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Thẻ đã tải')).toBeTruthy()
  expect(screen.queryByText('Đang tải thẻ…')).toBeNull()

  await act(async () => finish({ cards: [card('Thẻ mới')], nextOffset: null }))
  expect(screen.getByText('Thẻ mới')).toBeTruthy()
})

it('shares a pending or fresh catalog read for Kanban and List and allows a forced refresh', async () => {
  const active = vi.spyOn(archiveApi, 'readActiveBoard').mockResolvedValue([])
  const archived = vi.spyOn(archiveApi, 'readArchived').mockResolvedValue({ cards: [], lists: [] })
  const { refresh } = useArchiveStore.getState()
  const opening = { ifStale: true }

  await Promise.all([refresh('catalog-A', opening), refresh('catalog-A', opening)])
  await refresh('catalog-A', opening)
  expect(active).toHaveBeenCalledTimes(1)
  expect(archived).toHaveBeenCalledTimes(1)

  await refresh('catalog-A')
  expect(active).toHaveBeenCalledTimes(2)
  expect(archived).toHaveBeenCalledTimes(2)
})
