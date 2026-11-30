// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CardDetailsModal } from './CardDetailsModal'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import * as api from '../../../api'
import * as mode from '../../../dataMode'
import type { Board } from '../types/board.types'
import { BOARD_ERROR_MESSAGES } from '../constants/board.constants'

vi.mock('../checklists/CardChecklists', () => ({ CardChecklists: () => null }))
vi.mock('../due-date/CardDueDate', () => ({ CardDueDate: () => null }))
vi.mock('../assignees/CardMembers', () => ({ CardMembers: () => null }))
vi.mock('../labels/CardLabels', () => ({ CardLabels: () => null }))
vi.mock('./CardActivity', () => ({ CardActivity: () => null }))
vi.mock('../attachments/CardAttachments', () => ({ CardAttachments: () => null }))
vi.mock('../archive/archiveStore', () => ({ useArchiveState: () => ({ data: null }) }))

const card = { id: 'card', title: 'Synthetic', description: '**Nguồn đã lưu**' }
const board = (role: Board['role'] = 'Member'): Board => ({ id: 'board', name: 'Synthetic', workspaceId: 'workspace', role,
  lists: [{ id: 'list', title: 'Synthetic', cards: [card] }, { id: 'other', title: 'Other', cards: [] }] })
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false } })
  vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: [] })
  useAuthStore.setState({ user: { id: 'synthetic', name: 'Synthetic', email: 'synthetic@example.test' }, isAuthenticated: true, token: 'synthetic' })
  useBoardStore.setState({ boards: [board()], currentBoardId: 'board' })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('closes description editing on downgrade, keeps saved content visible, discards old draft on restore', () => {
  const view = render(<CardDetailsModal board={board()} card={card} onClose={() => {}} />)
  fireEvent.click(screen.getByText('Nguồn đã lưu'))
  fireEvent.change(screen.getByRole('textbox', { name: 'Mô tả Markdown' }), { target: { value: 'Bản nháp cũ' } })
  view.rerender(<CardDetailsModal board={board('Observer')} card={card} onClose={() => {}} />)
  expect(screen.queryByRole('textbox', { name: 'Mô tả Markdown' })).toBeNull()
  expect(screen.getByText('Nguồn đã lưu')).toBeTruthy()
  expect(screen.getByRole('complementary', { name: 'Thêm vào thẻ' })).toBeTruthy()
  view.rerender(<CardDetailsModal board={board()} card={card} onClose={() => {}} />)
  expect(screen.queryByRole('textbox', { name: 'Mô tả Markdown' })).toBeNull()
  fireEvent.click(screen.getByText('Nguồn đã lưu'))
  expect((screen.getByRole('textbox', { name: 'Mô tả Markdown' }) as HTMLTextAreaElement).value).toBe(card.description)
})

it('closes an open mutation popover after downgrade while retaining navigation buttons', () => {
  const view = render(<CardDetailsModal board={board()} card={card} onClose={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thao tác cho thẻ' }))
  fireEvent.click(screen.getByRole('button', { name: 'Di chuyển thẻ' }))
  expect(screen.getByRole('dialog', { name: 'Di chuyển thẻ' })).toBeTruthy()
  view.rerender(<CardDetailsModal board={board('Observer')} card={card} onClose={() => {}} />)
  expect(screen.queryByRole('dialog', { name: 'Di chuyển thẻ' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Đính kèm' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Mở danh sách thành viên' })).toBeTruthy()
})

it('resets writing state when the account/session changes while preserving the card read view', async () => {
  const onClose = vi.fn()
  render(<CardDetailsModal board={board()} card={card} onClose={onClose} />)
  fireEvent.click(screen.getByText('Nguồn đã lưu'))
  await act(async () => useAuthStore.setState({ token: 'synthetic-new-session' }))
  expect(screen.queryByRole('textbox', { name: 'Mô tả Markdown' })).toBeNull()
  expect(screen.getByText('Nguồn đã lưu')).toBeTruthy()
  expect(onClose).not.toHaveBeenCalled()
})

it('closes the open header menu on downgrade and hides write actions from Observer', () => {
  const view = render(<CardDetailsModal board={board()} card={card} onClose={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thao tác cho thẻ' }))
  expect(screen.getByRole('dialog', { name: 'Thao tác thẻ' })).toBeTruthy()
  view.rerender(<CardDetailsModal board={board('Observer')} card={card} onClose={() => {}} />)
  expect(screen.queryByRole('dialog', { name: 'Thao tác thẻ' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thao tác cho thẻ' }))
  expect(screen.getByRole('button', { name: 'Sao chép' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Di chuyển thẻ' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Lưu trữ thẻ' })).toBeNull()
})

it('reports description HTTP 403 even after the denied editor is removed', async () => {
  vi.spyOn(mode, 'isMockMode').mockReturnValue(false)
  function LiveDetails() {
    const current = useBoardStore(state => state.boards[0])
    return <CardDetailsModal board={current} card={current.lists[0].cards[0]} onClose={() => {}} />
  }
  vi.mocked(api.apiRequest).mockRejectedValue(new api.ApiError('Synthetic forbidden', 403))
  render(<LiveDetails />)
  fireEvent.click(screen.getByText('Nguồn đã lưu'))
  fireEvent.change(screen.getByRole('textbox', { name: 'Mô tả Markdown' }), { target: { value: 'Synthetic denied' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
  await waitFor(() => expect(useBoardStore.getState().boards[0].role).toBeUndefined())
  expect(screen.queryByRole('textbox', { name: 'Mô tả Markdown' })).toBeNull()
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(BOARD_ERROR_MESSAGES.FORBIDDEN))
  expect(screen.getByText('Nguồn đã lưu')).toBeTruthy()
})
