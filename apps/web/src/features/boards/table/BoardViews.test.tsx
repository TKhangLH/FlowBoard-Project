// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BoardViews } from './BoardViews'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'

const mockBoard: Board = {
  id: 'board-123',
  name: 'Test Board',
  workspaceId: 'ws-1',
  role: 'Member',
  lists: [],
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('BoardViews (View Switcher Framework)', () => {
  it('renders all four view tabs and defaults to Kanban view', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(
      <BoardViews boardId="board-123">
        <div data-testid="kanban-content">Nội dung Kanban</div>
      </BoardViews>,
    )

    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Kanban',
      'Table View',
      'List View',
      'Calendar View',
    ])

    const kanbanTab = screen.getByRole('tab', { name: 'Kanban' })
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')
    expect(kanbanTab.getAttribute('tabindex')).toBe('0')

    const tableTab = screen.getByRole('tab', { name: 'Table View' })
    expect(tableTab.getAttribute('aria-selected')).toBe('false')
    expect(tableTab.getAttribute('tabindex')).toBe('-1')

    expect(screen.getByTestId('kanban-content')).toBeDefined()
  })

  it('switches between tabs on click and renders the respective panel', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(
      <BoardViews boardId="board-123">
        <div data-testid="kanban-content">Nội dung Kanban</div>
      </BoardViews>,
    )

    // Switch to List View
    const listTab = screen.getByRole('tab', { name: 'List View' })
    fireEvent.click(listTab)
    expect(listTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByTestId('kanban-content')).toBeNull()
    expect(screen.getByRole('region', { name: /Chế độ xem Danh sách/i })).toBeDefined()

    // Switch to Calendar View
    const calendarTab = screen.getByRole('tab', { name: 'Calendar View' })
    fireEvent.click(calendarTab)
    expect(calendarTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('region', { name: 'Chế độ xem Lịch' })).toBeDefined()

    // Switch back to Kanban
    const kanbanTab = screen.getByRole('tab', { name: 'Kanban' })
    fireEvent.click(kanbanTab)
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('kanban-content')).toBeDefined()
  })

  it('navigates through tabs with keyboard Arrow keys, Home and End', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(
      <BoardViews boardId="board-123">
        <div data-testid="kanban-content">Nội dung Kanban</div>
      </BoardViews>,
    )

    const kanbanTab = screen.getByRole('tab', { name: 'Kanban' })
    const tableTab = screen.getByRole('tab', { name: 'Table View' })
    const listTab = screen.getByRole('tab', { name: 'List View' })
    const calendarTab = screen.getByRole('tab', { name: 'Calendar View' })

    // ArrowRight: Kanban -> Table View
    fireEvent.keyDown(kanbanTab, { key: 'ArrowRight' })
    expect(tableTab.getAttribute('aria-selected')).toBe('true')

    // ArrowRight: Table View -> List View
    fireEvent.keyDown(tableTab, { key: 'ArrowRight' })
    expect(listTab.getAttribute('aria-selected')).toBe('true')

    // End: List View -> Calendar View
    fireEvent.keyDown(listTab, { key: 'End' })
    expect(calendarTab.getAttribute('aria-selected')).toBe('true')

    // ArrowRight wraps around: Calendar View -> Kanban
    fireEvent.keyDown(calendarTab, { key: 'ArrowRight' })
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')

    // ArrowLeft wraps around: Kanban -> Calendar View
    fireEvent.keyDown(kanbanTab, { key: 'ArrowLeft' })
    expect(calendarTab.getAttribute('aria-selected')).toBe('true')

    // Home: Calendar View -> Kanban
    fireEvent.keyDown(calendarTab, { key: 'Home' })
    expect(kanbanTab.getAttribute('aria-selected')).toBe('true')
  })
})
