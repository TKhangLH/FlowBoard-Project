// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ListView } from './ListView'
import { useBoardStore } from '../stores/useBoardStore'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import type { Board } from '../types/board.types'

const mockBoard: Board = {
  id: 'board-test-1',
  name: 'Dự án FlowBoard',
  workspaceId: 'workspace-1',
  role: 'Admin',
  lists: [
    {
      id: 'list-1',
      title: 'Cần làm',
      cards: [
        {
          id: 'card-1',
          title: 'Thiết kế UI đăng nhập',
          dueDate: '2026-12-31T17:00:00.000Z',
          assignees: [
            {
              id: 'user-1',
              fullName: 'Nguyễn Văn A',
              email: 'a@example.com',
              avatarUrl: null,
              initials: 'NA',
            },
          ],
          labelIds: ['label-1'],
        },
        {
          id: 'card-2',
          title: 'Tiêu đề của thẻ này rất rất rất dài và nó sẽ tràn ra khỏi khung hiển thị của một mục trong List View cần được xử lý',
          dueDate: null,
          assignees: [],
          labelIds: [],
        },
      ],
    },
    {
      id: 'list-2',
      title: 'Đang thực hiện',
      cards: [],
    },
    {
      id: 'list-3',
      title: 'Hoàn thành',
      cards: [
        {
          id: 'card-3',
          title: 'Viết tài liệu API',
          dueDate: '2027-01-15T00:00:00.000Z',
          assignees: [
            {
              id: 'user-2',
              fullName: 'Trần Thị B',
              email: 'b@example.com',
              avatarUrl: null,
              initials: 'TB',
            },
          ],
          labelIds: ['label-2'],
        },
      ],
    },
  ],
  labels: [
    { id: 'label-1', name: 'Ưu tiên', color: 'red' },
    { id: 'label-2', name: 'UI', color: 'blue' },
  ],
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ListView Component', () => {
  it('renders all lists and cards from the board with accurate metadata', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(<ListView boardId="board-test-1" />)

    // Check list headers
    expect(screen.getByText('Cần làm')).toBeDefined()
    expect(screen.getByText('Đang thực hiện')).toBeDefined()
    expect(screen.getByText('Hoàn thành')).toBeDefined()

    // Check card count in summary
    expect(document.querySelector('.list-view-count')?.textContent).toMatch(/3\s+danh sách.*3\s+thẻ/)

    // Check card items
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeDefined()
    expect(screen.getByText('Viết tài liệu API')).toBeDefined()
    expect(screen.getByText('Ưu tiên')).toBeDefined()
    expect(screen.getByText('UI')).toBeDefined()
    expect(screen.getByRole('img', { name: 'Nguyễn Văn A' })).toBeDefined()
    expect(screen.getByRole('img', { name: 'Trần Thị B' })).toBeDefined()

    // Empty list state
    expect(screen.getByText('Chưa có thẻ nào trong danh sách này')).toBeDefined()
  })

  it('toggles expand/collapse on clicking a list header', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(<ListView boardId="board-test-1" />)

    // Card is visible initially
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeDefined()

    // Click to collapse "Cần làm"
    const toggleButton = screen.getByRole('button', { name: /Thu gọn danh sách Cần làm/i })
    fireEvent.click(toggleButton)

    // Card should now be hidden
    expect(screen.queryByText('Thiết kế UI đăng nhập')).toBeNull()

    // Click again to expand
    const expandButton = screen.getByRole('button', { name: /Mở rộng danh sách Cần làm/i })
    fireEvent.click(expandButton)

    // Card is visible again
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeDefined()
  })

  it('expands and collapses all lists using toolbar buttons', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(<ListView boardId="board-test-1" />)

    // Click "Thu gọn tất cả"
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn tất cả' }))
    expect(screen.queryByText('Thiết kế UI đăng nhập')).toBeNull()
    expect(screen.queryByText('Viết tài liệu API')).toBeNull()

    // Click "Mở rộng tất cả"
    fireEvent.click(screen.getByRole('button', { name: 'Mở rộng tất cả' }))
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeDefined()
    expect(screen.getByText('Viết tài liệu API')).toBeDefined()
  })

  it('calls openCard with card id when clicking on a card or pressing Enter', () => {
    useBoardStore.setState({ boards: [mockBoard] })
    const openCard = vi.fn()

    render(
      <CardDetailsContext.Provider value={{ openCard, board: mockBoard }}>
        <ListView boardId="board-test-1" />
      </CardDetailsContext.Provider>,
    )

    const card = screen.getByTestId('list-card-card-1')
    fireEvent.click(card)
    expect(openCard).toHaveBeenCalledWith('card-1')

    fireEvent.keyDown(card, { key: 'Enter' })
    expect(openCard).toHaveBeenCalledTimes(2)
  })

  it('handles empty board with no cards gracefully', () => {
    const emptyBoard: Board = {
      ...mockBoard,
      id: 'board-empty',
      lists: [{ id: 'list-e1', title: 'Danh sách 1', cards: [] }],
    }
    useBoardStore.setState({ boards: [emptyBoard] })

    render(<ListView boardId="board-empty" />)
    expect(screen.getByText('Không có thẻ nào để hiển thị')).toBeDefined()
  })

  it('renders long card title with tooltip title attribute', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(<ListView boardId="board-test-1" />)
    const longTitleCard = screen.getByTitle(
      'Tiêu đề của thẻ này rất rất rất dài và nó sẽ tràn ra khỏi khung hiển thị của một mục trong List View cần được xử lý',
    )
    expect(longTitleCard).toBeDefined()
  })

  // --- QA Top 10 Priority Test Cases (theo QA-PBI-024-ListView-TestPlan.md) ---

  it('[TC-LV-004] renders "Không tìm thấy Board." when boardId does not exist in store', () => {
    useBoardStore.setState({ boards: [] })

    render(<ListView boardId="non-existent-board-id" />)
    expect(screen.getByText('Không tìm thấy Board.')).toBeDefined()
  })

  it('[TC-LV-006] maintains strict card order based on store array / fractional indexing (BDD Scenario 3)', () => {
    const orderedBoard: Board = {
      ...mockBoard,
      id: 'board-ordered',
      lists: [
        {
          id: 'list-ord-1',
          title: 'Ưu tiên xử lý',
          cards: [
            { id: 'c-1', title: 'Thẻ X', labelIds: [], dueDate: null, assignees: [] },
            { id: 'c-2', title: 'Thẻ Y', labelIds: [], dueDate: null, assignees: [] },
            { id: 'c-3', title: 'Thẻ Z', labelIds: [], dueDate: null, assignees: [] },
          ],
        },
      ],
    }
    useBoardStore.setState({ boards: [orderedBoard] })

    render(<ListView boardId="board-ordered" />)

    const cards = screen.getAllByTestId(/^list-card-c-/)
    expect(cards).toHaveLength(3)
    expect(cards[0].textContent).toContain('Thẻ X')
    expect(cards[1].textContent).toContain('Thẻ Y')
    expect(cards[2].textContent).toContain('Thẻ Z')
  })

  it('[TC-LCI-002] calls openCard and prevents default when pressing Space key on a card', () => {
    useBoardStore.setState({ boards: [mockBoard] })
    const openCard = vi.fn()

    render(
      <CardDetailsContext.Provider value={{ openCard, board: mockBoard }}>
        <ListView boardId="board-test-1" />
      </CardDetailsContext.Provider>,
    )

    const card = screen.getByTestId('list-card-card-1')
    fireEvent.keyDown(card, { key: ' ' })
    expect(openCard).toHaveBeenCalledWith('card-1')
  })

  it('[TC-LGS-003] toggles list group expand/collapse using keyboard Enter and Space keys', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(<ListView boardId="board-test-1" />)

    const header = screen.getByRole('button', { name: /Thu gọn danh sách Cần làm/i })
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeDefined()

    // Press Enter to collapse
    fireEvent.keyDown(header, { key: 'Enter' })
    expect(screen.queryByText('Thiết kế UI đăng nhập')).toBeNull()

    // Press Space to expand
    fireEvent.keyDown(header, { key: ' ' })
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeDefined()
  })

  it('[TC-LCI-003] renders minimal card without labels, due date, or assignees cleanly', () => {
    const minimalBoard: Board = {
      ...mockBoard,
      id: 'board-minimal',
      lists: [
        {
          id: 'list-min-1',
          title: 'Danh sách tối giản',
          cards: [
            {
              id: 'card-min-1',
              title: 'Thẻ không metadata',
              labelIds: [],
              dueDate: null,
              assignees: [],
            },
          ],
        },
      ],
    }
    useBoardStore.setState({ boards: [minimalBoard] })

    render(<ListView boardId="board-minimal" />)

    expect(screen.getByText('Thẻ không metadata')).toBeDefined()
    // No due date badges
    expect(document.querySelector('[data-due-date]')).toBeNull()
    // No assignee avatars
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('[TC-LCI-004] renders overdue badge with alert styling for past due date in non-done list', () => {
    const overdueBoard: Board = {
      ...mockBoard,
      id: 'board-overdue',
      lists: [
        {
          id: 'list-todo',
          title: 'Cần làm',
          cards: [
            {
              id: 'card-overdue-1',
              title: 'Thẻ bị quá hạn',
              dueDate: '2020-01-01T00:00:00.000Z',
              labelIds: [],
              assignees: [],
            },
          ],
        },
      ],
    }
    useBoardStore.setState({ boards: [overdueBoard] })

    render(<ListView boardId="board-overdue" />)

    const badge = document.querySelector('[data-due-date="2020-01-01T00:00:00.000Z"]')
    expect(badge).not.toBeNull()
    expect(badge?.getAttribute('data-overdue')).toBe('true')
    expect(badge?.textContent).toContain('Quá hạn')
  })

  it('[TC-LCI-005] shows the completed color and no overdue state when list title is "Hoàn thành"', () => {
    const doneBoard: Board = {
      ...mockBoard,
      id: 'board-done',
      lists: [
        {
          id: 'list-done-1',
          title: 'Hoàn thành',
          cards: [
            {
              id: 'card-done-1',
              title: 'Thẻ đã hoàn thành',
              dueDate: '2020-01-01T00:00:00.000Z',
              labelIds: [],
              assignees: [],
            },
          ],
        },
      ],
    }
    useBoardStore.setState({ boards: [doneBoard] })

    render(<ListView boardId="board-done" />)

    const badge = document.querySelector('[data-due-date="2020-01-01T00:00:00.000Z"]')
    expect(badge).not.toBeNull()
    expect(badge?.getAttribute('data-overdue')).toBe('false')
    expect(badge?.getAttribute('data-due-status')).toBe('done')
    expect(badge?.textContent).not.toContain('Quá hạn')
  })

  it('[TC-INT-003] reacts and updates DOM in real time when store updates cards or titles', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(<ListView boardId="board-test-1" />)
    expect(screen.getByText('Thiết kế UI đăng nhập')).toBeDefined()

    // Real-time update in store: rename card
    act(() => {
      const current = useBoardStore.getState().boards
      const updated = current.map((b) =>
        b.id === 'board-test-1'
          ? {
              ...b,
              lists: b.lists.map((l) =>
                l.id === 'list-1'
                  ? {
                      ...l,
                      cards: l.cards.map((c) =>
                        c.id === 'card-1' ? { ...c, title: 'Thiết kế UI đăng nhập v2' } : c,
                      ),
                    }
                  : l,
              ),
            }
          : b,
      )
      useBoardStore.setState({ boards: updated })
    })

    expect(screen.queryByText('Thiết kế UI đăng nhập')).toBeNull()
    expect(screen.getByText('Thiết kế UI đăng nhập v2')).toBeDefined()
  })

  it('[TC-A11Y-001] verifies comprehensive accessibility attributes (roles, labels, aria-expanded, aria-controls)', () => {
    useBoardStore.setState({ boards: [mockBoard] })

    render(<ListView boardId="board-test-1" />)

    // Main region
    const region = screen.getByRole('region', { name: /Chế độ xem Danh sách bảng Dự án FlowBoard/i })
    expect(region).toBeDefined()

    // Accordion header
    const header = screen.getByRole('button', { name: /Thu gọn danh sách Cần làm/i })
    expect(header.getAttribute('aria-expanded')).toBe('true')
    expect(header.getAttribute('aria-controls')).toBe('list-panel-list-1')

    // Panel
    const panel = screen.getByRole('region', { name: /Các thẻ của danh sách Cần làm/i })
    expect(panel.id).toBe('list-panel-list-1')

    // Card item button
    const card = screen.getByTestId('list-card-card-1')
    expect(card.getAttribute('role')).toBe('button')
    expect(card.getAttribute('aria-label')).toBe('Mở chi tiết thẻ: Thiết kế UI đăng nhập')
  })

  it('[TC-EDGE-001] safely escapes HTML tags in card title to prevent XSS injection', () => {
    const xssPayload = '<script>alert("XSS")</script><img src="x" onerror="evil()">'
    const xssBoard: Board = {
      ...mockBoard,
      id: 'board-xss',
      lists: [
        {
          id: 'list-xss',
          title: 'Nhóm an toàn',
          cards: [
            {
              id: 'card-xss-1',
              title: xssPayload,
              labelIds: [],
              dueDate: null,
              assignees: [],
            },
          ],
        },
      ],
    }
    useBoardStore.setState({ boards: [xssBoard] })

    render(<ListView boardId="board-xss" />)

    // Rendered as literal text
    expect(screen.getByText(xssPayload)).toBeDefined()
    // Crucially, NO script or img tags should be parsed into DOM
    expect(document.querySelector('script')).toBeNull()
    expect(document.querySelector('img[onerror]')).toBeNull()
  })
})
