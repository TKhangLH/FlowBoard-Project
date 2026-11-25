// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardDetailsModal } from './CardDetailsModal'
import { KanbanBoard } from './KanbanBoard'
import type { Board, BoardCardItem } from '../types/board.types'
import * as dataMode from '../../../dataMode'
import { useBoardStore } from '../stores/useBoardStore'

vi.mock('../archive/archiveStore', () => {
  const useArchiveStore = Object.assign(
    (selector?: (state: { boards: Record<string, unknown> }) => unknown) =>
      selector ? selector({ boards: {} }) : { boards: {} },
    { getState: () => ({ boards: {} }) },
  )
  return {
    useArchiveState: () => ({ data: null }),
    useArchiveStore,
  }
})
vi.mock('../checklists/CardChecklists', () => ({ CardChecklists: () => null }))
vi.mock('../due-date/CardDueDate', () => ({ CardDueDate: () => null }))
vi.mock('../assignees/CardMembers', () => ({ CardMembers: () => null }))
vi.mock('../labels/CardLabels', () => ({ CardLabels: () => null }))
vi.mock('./CardActivity', () => ({ CardActivity: () => null }))
vi.mock('./CardSidebar', () => ({ CardSidebar: () => <aside aria-label="Thao tác với thẻ" /> }))

const savedShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const savedClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')

const board: Board = {
  id: 'board-1',
  name: 'Bảng',
  workspaceId: 'workspace-1',
  lists: [{ id: 'list-1', title: 'Việc cần làm', cards: [] }],
}
const card: BoardCardItem = { id: 'card-1', title: 'Thẻ thử nghiệm' }

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) { this.open = true },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) { this.open = false },
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  if (savedShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', savedShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (savedClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', savedClose)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

describe('CardDetailsModal responsive layout', () => {
  it('keeps content and sidebar in one column at 360px', () => {
    const { container } = render(<CardDetailsModal board={board} card={card} onClose={() => { }} />)
    const dialog = screen.getByRole('dialog')
    const layout = container.querySelector('.flow-modal__panel > div.flex.flex-col')

    expect(window.innerWidth).toBe(360)
    expect(dialog).toBeTruthy()
    expect(layout?.classList.contains('flex-col')).toBe(true)
    expect(layout?.classList.contains('md:flex-row')).toBe(true)
    expect(layout?.querySelector('main')?.parentElement).toBe(layout)
    expect(layout?.querySelector('aside')?.parentElement).toBe(layout)
  })

  it('focuses the close control instead of the card title on open', () => {
    render(<CardDetailsModal board={board} card={{ ...card, description: '' }} onClose={() => { }} />)

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đóng cửa sổ' }))
  })

  it('opens the same saved-description modal by clicking the card surface', () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    const savedCard = { ...card, description: '**Mô tả dùng chung**' }
    const savedBoard = { ...board, role: 'Member' as const, lists: [{ ...board.lists[0], cards: [savedCard] }] }
    useBoardStore.setState({ boards: [savedBoard], currentBoardId: savedBoard.id })
    render(<KanbanBoard board={savedBoard} onBack={() => { }} />)

    const cardSurface = screen.getByText(savedCard.title).closest('[data-card-id]')
    expect(cardSurface).not.toBeNull()
    fireEvent.click(cardSurface!)

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Mô tả dùng chung').tagName).toBe('STRONG')
    expect(screen.queryByRole('button', { name: /Mở chi tiết thẻ/ })).toBeNull()
  })

  it('edits, previews, saves, and updates the description in the board store', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    const savedCard = { ...card }
    const savedBoard = { ...board, role: 'Member' as const, lists: [{ ...board.lists[0], cards: [savedCard] }] }
    useBoardStore.setState({ boards: [savedBoard], currentBoardId: savedBoard.id })
    render(<CardDetailsModal board={savedBoard} card={savedCard} onClose={() => { }} />)

    expect(screen.queryByText('Chưa có dữ liệu mô tả cho thẻ này.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mô tả chi tiết hơn...' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Mô tả Markdown' }), {
      target: { value: '**Mô tả mới**' },
    })
    fireEvent.click(screen.getByRole('tab', { name: 'Xem trước' }))
    expect(screen.getByText('Mô tả mới').tagName).toBe('STRONG')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))

    await waitFor(() => {
      expect(useBoardStore.getState().getBoardById(savedBoard.id)?.lists[0].cards[0].description)
        .toBe('**Mô tả mới**')
    })
  })
})
