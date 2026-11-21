// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { Board } from '../types/board.types'
import { CardAssignees } from './CardAssignees'
import { MemberAvatar } from './AssigneeAvatars'
import { assigneeApi } from './assigneeApi'
import { toggleAssignee } from './assigneeData'
import { mockAssignableMembers } from '../../../mock/assignees'
import { KanbanCard } from '../components/KanbanCard'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import * as api from '../../../api'

const initial = (role: Board['role'] = 'Member'): Board => ({ id: 'test-board', workspaceId: 'test-ws', name: 'Test', role,
  lists: [{ id: 'todo', title: 'Todo', cards: [{ id: 'test-card', title: 'Task' }] }, { id: 'doing', title: 'Doing', cards: [] }] })
const current = () => useBoardStore.getState().boards[0]
const card = () => current().lists.flatMap(list => list.cards).find(item => item.id === 'test-card')!
function Live() {
  const board = useBoardStore(state => state.boards[0])
  const item = board.lists.flatMap(list => list.cards)[0]
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null)
  const selectedCard = board.lists.flatMap(list => list.cards).find(card => card.id === selectedCardId)
  return <CardDetailsContext.Provider value={{ board, openCard: setSelectedCardId }}>
    <KanbanCard card={item} />
    <button type="button" aria-label={`Mở chi tiết thẻ ${item.title}`} onClick={() => setSelectedCardId(item.id)} />
    <CardAssignees board={board} card={item} />
    {selectedCard && <CardDetailsModal key={`${board.id}:${selectedCard.id}`} board={board} card={selectedCard} onClose={() => setSelectedCardId(null)} />}
  </CardDetailsContext.Provider>
}
beforeEach(() => {
  useBoardStore.setState({ boards: [initial()], currentBoardId: 'test-board' })
  useAuthStore.setState({ token: 'synthetic-test-token', isAuthenticated: true })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('PBI-016 assignees', () => {
  it('assigns multiple Board members, shows avatars, then unassigns one', async () => {
    render(<Live />)
    fireEvent.click(screen.getByRole('button', { name: 'Thành viên' }))
    const a = await screen.findByRole('checkbox', { name: 'Nguyễn Văn A' })
    fireEvent.click(a)
    await waitFor(() => expect(card().assignees).toHaveLength(1))
    await waitFor(() => expect((a as HTMLInputElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Trần Thị B' }))
    await waitFor(() => expect(card().assignees).toHaveLength(2))
    const kanban = screen.getAllByRole('listitem')[0]
    expect(within(kanban).getByRole('img', { name: 'Nguyễn Văn A' })).toBeTruthy()
    expect(within(kanban).getByRole('img', { name: 'Trần Thị B' })).toBeTruthy()
    await waitFor(() => expect((a as HTMLInputElement).disabled).toBe(false))
    fireEvent.click(a)
    await waitFor(() => expect(card().assignees?.map(member => member.fullName)).toEqual(['Trần Thị B']))
    expect(within(kanban).queryByRole('img', { name: 'Nguyễn Văn A' })).toBeNull()
  })

  it('lists only Board members, filters by name, rejects outsiders', async () => {
    render(<Live />)
    fireEvent.click(screen.getByRole('button', { name: 'Thành viên' }))
    await screen.findByRole('checkbox', { name: 'Nguyễn Văn A' })
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Trần' } })
    expect(screen.queryByRole('checkbox', { name: 'Nguyễn Văn A' })).toBeNull()
    await expect(toggleAssignee('test-board', 'test-card', 'outsider', true)).rejects.toThrow('Chỉ được gán')
    expect(card().assignees).toBeUndefined()
  })

  it.each(['Observer', undefined] as const)('does not expose editing or call mutation for role %s', async role => {
    const board = initial(); board.role = role
    useBoardStore.setState({ boards: [board] })
    const spy = vi.spyOn(assigneeApi, 'toggle')
    render(<Live />)
    expect(screen.queryByRole('button', { name: 'Thành viên' })).toBeNull()
    await expect(toggleAssignee(board.id, 'test-card', 'outsider', true)).rejects.toThrow('quyền')
    expect(spy).not.toHaveBeenCalled()
  })

  it('preserves assignments on mutation failure and supports retry', async () => {
    const spy = vi.spyOn(assigneeApi, 'toggle').mockRejectedValueOnce(new Error('Không thể lưu'))
    render(<Live />)
    fireEvent.click(screen.getByRole('button', { name: 'Thành viên' }))
    const checkbox = await screen.findByRole('checkbox', { name: 'Nguyễn Văn A' })
    fireEvent.click(checkbox)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Không thể lưu')
    expect(card().assignees).toBeUndefined()
    spy.mockRestore()
    fireEvent.click(checkbox)
    await waitFor(() => expect(card().assignees).toHaveLength(1))
  })

  it('supports retry after member loading fails', async () => {
    vi.spyOn(assigneeApi, 'members').mockRejectedValueOnce(new Error('offline'))
    render(<Live />)
    fireEvent.click(screen.getByRole('button', { name: 'Thành viên' }))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByRole('checkbox', { name: 'Nguyễn Văn A' })).toBeTruthy()
  })

  it('patches only assignees on the latest card after a concurrent move/edit', async () => {
    const members = mockAssignableMembers('test-board')
    let resolve!: (value: typeof members) => void
    vi.spyOn(assigneeApi, 'toggle').mockImplementation(() => new Promise(done => { resolve = done }))
    const task = toggleAssignee('test-board', 'test-card', members[0].id, true)
    const board = current()
    useBoardStore.setState({ boards: [{ ...board, lists: [{ ...board.lists[0], cards: [] },
      { ...board.lists[1], cards: [{ ...card(), title: 'Latest' }] }] }] })
    resolve([members[0]])
    await task
    expect(current().lists[0].cards).toHaveLength(0)
    expect(card().title).toBe('Latest')
    expect(card().assignees).toHaveLength(1)
  })

  it('ignores a pending update after session changes and rejects duplicate submissions', async () => {
    const members = mockAssignableMembers('test-board')
    let resolve!: (value: typeof members) => void
    vi.spyOn(assigneeApi, 'toggle').mockImplementation(() => new Promise(done => { resolve = done }))
    const task = toggleAssignee('test-board', 'test-card', members[0].id, true)
    await expect(toggleAssignee('test-board', 'test-card', members[1].id, true)).rejects.toThrow('Đang cập nhật')
    useAuthStore.setState({ token: null, isAuthenticated: false })
    resolve([members[0]])
    await expect(task).rejects.toThrow('phiên đăng nhập')
    expect(card().assignees).toBeUndefined()
  })

  it('rejects malformed or mismatched mutation responses', async () => {
    const spy = vi.spyOn(api, 'apiRequest').mockResolvedValueOnce({ data: { cardId: 'other', assignees: [] } })
    await expect(assigneeApi.toggle('test-card', 'user', true)).rejects.toThrow('không hợp lệ')
    spy.mockResolvedValueOnce({ data: { broken: true } })
    await expect(assigneeApi.members('test-board')).rejects.toThrow('không hợp lệ')
  })

  it('opens the details dialog and restores focus on closing', async () => {
    // jsdom allows React autofocus inside a closed dialog; native dialogs are inert until opened.
    const focus = HTMLElement.prototype.focus
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      const dialog = this.closest('dialog')
      if (!dialog || dialog.open) focus.call(this, options)
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value() {} })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, writable: true, value() {} })
    vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) {
      this.open = true
      this.querySelector<HTMLButtonElement>('button')?.focus()
    })
    vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) { this.open = false })
    render(<Live />)
    const button = screen.getByRole('button', { name: 'Mở chi tiết thẻ Task' })
    button.focus()
    fireEvent.click(button)
    expect(screen.getByRole('dialog', { name: 'Chi tiết thẻ: Task' })).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Đóng cửa sổ' })) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('[PBI-043] MemberAvatar renders base64 data URL and falls back to initials on null', () => {
    const memberWithBase64 = {
      id: 'user-base64',
      fullName: 'John Doe',
      email: 'john@example.com',
      avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      initials: 'JD',
      role: 'Member' as const,
    }
    const { rerender } = render(<MemberAvatar member={memberWithBase64} />)
    const img = screen.getByRole('img', { name: 'John Doe' }).querySelector('img')
    expect(img).toBeTruthy()
    expect(img?.getAttribute('src')).toContain('data:image/png;base64')

    fireEvent.error(img!)
    expect(screen.getByRole('img', { name: 'John Doe' }).textContent).toBe('JD')
    rerender(<MemberAvatar member={{ ...memberWithBase64, avatarUrl: 'https://example.test/new-avatar.png' }} />)
    expect(screen.getByRole('img', { name: 'John Doe' }).querySelector('img')?.getAttribute('src'))
      .toBe('https://example.test/new-avatar.png')

    const memberNull = { ...memberWithBase64, avatarUrl: null }
    rerender(<MemberAvatar member={memberNull} />)
    expect(screen.getByRole('img', { name: 'John Doe' }).textContent).toBe('JD')
  })
})
