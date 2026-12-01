// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CalendarView } from './CalendarView'
import * as calendarApi from './calendarApi'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import type { Board } from '../types/board.types'

vi.mock('../components/CardDetailsModal', () => ({
  CardDetailsModal: ({ onClose }: { onClose: () => void }) => <div role="dialog" aria-label="Synthetic Card">
    <button onClick={onClose}>Close synthetic Card</button>
  </div>,
}))
const card = { id: 'synthetic-card', title: 'Synthetic Card', listId: 'synthetic-list', listTitle: 'Todo',
  position: 'a0', dueDate: new Date().toISOString(), labels: [], assignees: [] }
const board: Board = { id: 'synthetic-board', name: 'Synthetic Board', workspaceId: 'synthetic-workspace', role: 'Member',
  lists: [{ id: card.listId, title: 'Todo', cards: [{ ...card, labelIds: [] }] }] }
beforeEach(() => {
  useBoardStore.setState({ boards: [board] })
  useArchiveStore.setState({ boards: {} })
  vi.spyOn(calendarApi, 'fetchAllCalendarCards').mockResolvedValue([card])
  vi.spyOn(calendarApi, 'fetchUnscheduledCards').mockResolvedValue([])
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('opens exactly one context-owned dialog and closes it with one action', async () => {
  function BoardOwner() {
    const [selected, setSelected] = useState<string | null>(null)
    return <CardDetailsContext.Provider value={{ board, openCard: setSelected }}>
      <CalendarView boardId={board.id} />
      {selected && <div role="dialog" aria-label="Synthetic Card"><button onClick={() => setSelected(null)}>Close synthetic Card</button></div>}
    </CardDetailsContext.Provider>
  }
  const view = render(<BoardOwner />)
  await screen.findByText(card.title)
  fireEvent.click(view.container.querySelector('.fc-event')!)
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Close synthetic Card' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('retains a local dialog when rendered without a Board owner', async () => {
  const view = render(<CalendarView boardId={board.id} />)
  await screen.findByText(card.title)
  fireEvent.click(view.container.querySelector('.fc-event')!)
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Close synthetic Card' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('uses an explicit onCardClick before the context or local dialog', async () => {
  const explicit = vi.fn(), context = vi.fn()
  const view = render(<CardDetailsContext.Provider value={{ board, openCard: context }}>
    <CalendarView boardId={board.id} onCardClick={explicit} />
  </CardDetailsContext.Provider>)
  await screen.findByText(card.title)
  fireEvent.click(view.container.querySelector('.fc-event')!)
  expect(explicit).toHaveBeenCalledExactlyOnceWith(card.id)
  expect(context).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('opens an unscheduled card through the shared details context', async () => {
  const openCard = vi.fn()
  vi.mocked(calendarApi.fetchAllCalendarCards).mockResolvedValue([])
  vi.mocked(calendarApi.fetchUnscheduledCards).mockResolvedValue([{ ...card, dueDate: null }])
  render(<CardDetailsContext.Provider value={{ board, openCard }}>
    <CalendarView boardId={board.id} />
  </CardDetailsContext.Provider>)
  fireEvent.click(await screen.findByRole('button', { name: card.title }))
  expect(openCard).toHaveBeenCalledExactlyOnceWith(card.id)
})
