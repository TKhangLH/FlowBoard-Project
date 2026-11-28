// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CalendarView } from './CalendarView'
import * as calendarApi from './calendarApi'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import type { Board } from '../types/board.types'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('real FullCalendar keeps settled renders quiet and reloads changed range, archive revision and board', async () => {
  const boards: Board[] = ['synthetic-A', 'synthetic-B'].map(id => ({
    id, name: id, workspaceId: 'synthetic-workspace', role: 'Member', lists: [],
  }))
  useBoardStore.setState({ boards })
  useArchiveStore.setState({ boards: {} })
  const range = vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValue([])
  const unscheduled = vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValue([])
  const view = render(<CalendarView boardId="synthetic-A" />)
  await waitFor(() => expect(view.container.querySelector('[aria-busy="false"]')).not.toBeNull())
  expect(range).toHaveBeenCalledTimes(1)
  expect(unscheduled).toHaveBeenCalledTimes(1)
  const initial = range.mock.calls[0]
  view.rerender(<CalendarView boardId="synthetic-A" onCardClick={() => {}} />)
  expect(range).toHaveBeenCalledTimes(1)
  fireEvent.click(view.container.querySelector('.fc-next-button')!)
  await waitFor(() => expect(view.container.querySelector('[aria-busy="false"]')).not.toBeNull())
  expect(range).toHaveBeenCalledTimes(2)
  expect(range.mock.calls[1][1]).not.toBe(initial[1])
  const next = range.mock.calls[1]
  await act(async () => {
    useArchiveStore.setState({ boards: { 'synthetic-A': {
      loading: false, pending: false, needsRefresh: false, error: null, revision: 1, catalogReady: true,
    } } })
  })
  expect(range).toHaveBeenCalledTimes(3)
  expect(range.mock.calls[2].slice(0, 3)).toEqual(next.slice(0, 3))
  view.rerender(<CalendarView boardId="synthetic-B" />)
  await waitFor(() => expect(view.container.querySelector('[aria-busy="false"]')).not.toBeNull())
  expect(range).toHaveBeenCalledTimes(4)
  expect(range.mock.calls[3][0]).toBe('synthetic-B')
  expect(unscheduled).toHaveBeenCalledTimes(4)
  expect(unscheduled.mock.calls[3][0]).toBe('synthetic-B')
})
