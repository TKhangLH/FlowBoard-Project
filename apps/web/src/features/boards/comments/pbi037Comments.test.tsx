// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CardComments } from './CardComments'
import { commentApi } from './commentApi'
import type { CardCommentDto } from './comment'
import type { Board } from '../types/board.types'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { ApiError } from '../../../api'

const card = { id: 'card', title: 'Synthetic' }
const board = (role: Board['role'] = 'Member'): Board => ({ id: 'board', name: 'Synthetic', workspaceId: 'workspace', role,
  lists: [{ id: 'list', title: 'Synthetic', cards: [card] }] })
const comment: CardCommentDto = { id: 'comment', cardId: card.id, content: 'Trước', isEdited: false,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  author: { id: 'user', fullName: 'Synthetic', email: 'synthetic@example.test', avatarUrl: null, initials: 'S' } }

beforeEach(() => {
  useAuthStore.setState({ user: { id: 'user', name: 'Synthetic', email: 'synthetic@example.test' }, token: 'synthetic', isAuthenticated: true })
  vi.spyOn(commentApi, 'getCardComments').mockResolvedValue([comment])
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); window.history.replaceState(null, '', '/') })

it('treats quoted/bracketed URL comment IDs literally without a selector exception', async () => {
  vi.useFakeTimers()
  window.history.replaceState(null, '', `/?commentId=${encodeURIComponent('"], [data-other="x')}`)
  const selector = vi.spyOn(document, 'querySelector')
  await act(async () => { render(<CardComments board={board()} card={card} />) })
  await act(async () => { await vi.advanceTimersByTimeAsync(151) })
  expect(selector.mock.calls.some(([value]) => value.includes('data-other'))).toBe(false)
})

it('discards a pending create after role downgrade and clears the draft on re-upgrade', async () => {
  let finish!: (item: CardCommentDto) => void
  vi.spyOn(commentApi, 'createComment').mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const view = render(<CardComments board={board()} card={card} />)
  await screen.findByText('Trước')
  fireEvent.change(screen.getByRole('combobox', { name: 'Viết bình luận' }), { target: { value: 'Response cũ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
  view.rerender(<CardComments board={board('Observer')} card={card} />)
  await act(async () => finish({ ...comment, id: 'late', content: 'Response cũ' }))
  expect(screen.queryByText('Response cũ')).toBeNull()
  expect(screen.queryByRole('combobox')).toBeNull()
  view.rerender(<CardComments board={board()} card={card} />)
  await screen.findByText('Trước')
  expect((screen.getByRole('combobox') as HTMLTextAreaElement).value).toBe('')
})

it.each([401, 403])('closes writing after HTTP %i and prevents another mutation', async status => {
  const create = vi.spyOn(commentApi, 'createComment').mockRejectedValue(new ApiError('Denied', status))
  render(<CardComments board={board()} card={card} />)
  await screen.findByText('Trước')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Synthetic draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
  await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Chỉnh sửa' })).toBeNull()
  expect(create).toHaveBeenCalledOnce()
})

it('renders content, author and overlapping mention metadata as text, ignores contentHtml', async () => {
  const payload = '<img src=x onerror="globalThis.__pbi037=1">'
  const content = `@${payload} — tiếng Việt & script onerror`
  vi.mocked(commentApi.getCardComments).mockResolvedValue([{ ...comment, content, contentHtml: '<iframe srcdoc="bad"></iframe>',
    author: { ...comment.author, fullName: payload }, mentions: [
      { userId: 'user', displayName: payload, start: 0, end: payload.length + 1, isActive: true },
      { userId: null, displayName: payload, start: 1, end: 4, isActive: false },
      { userId: null, displayName: payload, start: 900, end: 999, isActive: true },
    ] }])
  const view = render(<CardComments board={board()} card={card} />)
  await screen.findByText(payload)
  expect(view.container.querySelector('p.whitespace-pre-wrap')?.textContent).toBe(content)
  expect(view.container.querySelector('img, script, iframe, [onerror]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }))
  expect((screen.getByRole('combobox', { name: 'Nội dung chỉnh sửa bình luận' }) as HTMLTextAreaElement).value).toBe(content)
})
