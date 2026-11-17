// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardDetailsModal } from './CardDetailsModal'
import type { Board, BoardCardItem } from '../types/board.types'

vi.mock('../archive/archiveStore', () => ({ useArchiveState: () => ({ data: null }) }))
vi.mock('../checklists/CardChecklists', () => ({ CardChecklists: () => null }))
vi.mock('../due-date/CardDueDate', () => ({ CardDueDate: () => null }))
vi.mock('../assignees/CardMembers', () => ({ CardMembers: () => null }))
vi.mock('../labels/CardLabels', () => ({ CardLabels: () => null }))
vi.mock('./CardActivity', () => ({ CardActivity: () => null }))
vi.mock('./CardDescription', () => ({ CardDescription: () => null }))
vi.mock('./CardHeader', () => ({ CardHeader: () => null }))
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
  if (savedShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', savedShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (savedClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', savedClose)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

describe('CardDetailsModal responsive layout', () => {
  it('keeps content and sidebar in one column at 360px', () => {
    const { container } = render(<CardDetailsModal board={board} card={card} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog')
    const layout = container.querySelector('.flow-modal__panel > div.flex.flex-col')

    expect(window.innerWidth).toBe(360)
    expect(dialog).toBeTruthy()
    expect(layout?.classList.contains('flex-col')).toBe(true)
    expect(layout?.classList.contains('sm:flex-row')).toBe(true)
    expect(layout?.querySelector('main')?.parentElement).toBe(layout)
    expect(layout?.querySelector('aside')?.parentElement).toBe(layout)
  })
})
