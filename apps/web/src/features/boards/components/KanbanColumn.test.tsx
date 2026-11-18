// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KanbanColumn } from './KanbanColumn'
import { within } from '@testing-library/react'
import { useBoardStore } from '../stores/useBoardStore'
import type { BoardList } from '../types/board.types'

const savedShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const savedClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
const list: BoardList = {
  id: 'list-with-cards',
  title: 'Đang làm',
  cards: [{ id: 'card-1', title: 'Thẻ mẫu' }],
}

beforeEach(() => {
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

describe('KanbanColumn list deletion', () => {
  it('shows server failure and keeps the confirmation open without deleting the list', async () => {
    let finishDelete!: (result: { success: boolean; error?: string }) => void
    const deleteList = vi.fn(() => new Promise<{ success: boolean; error?: string }>(resolve => {
      finishDelete = resolve
    }))
    useBoardStore.setState({ deleteList })
    render(<KanbanColumn boardId="board-1" list={list} index={0} canDelete />)

    fireEvent.click(screen.getByRole('button', { name: 'Menu danh sách Đang làm' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Xóa danh sách Đang làm' }))
    const dialog = screen.getByRole('dialog') as HTMLDialogElement
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa' }))

    expect((screen.getByRole('button', { name: 'Đang xóa…' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Hủy' }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => finishDelete({ success: false, error: 'Không thể xóa danh sách.' }))

    expect((await within(dialog).findByRole('alert')).textContent).toContain('Không thể xóa danh sách.')
    expect(dialog.open).toBe(true)
    expect(deleteList).toHaveBeenCalledExactlyOnceWith('board-1', list.id, true)
  })
})
