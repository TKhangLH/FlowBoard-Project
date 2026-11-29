// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { BoardViewCacheProvider } from './BoardViewCache'
import { CardChecklists } from './checklists/CardChecklists'
import { checklistApi } from './checklists/checklistApi'
import { CardComments } from './comments/CardComments'
import { commentApi } from './comments/commentApi'
import type { Board, BoardCardItem } from './types/board.types'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useAuthStore.setState({ user: null, isAuthenticated: false })
})

it('restores the checklist and comments only for the card and session that loaded them', async () => {
  const user = { id: 'viewer-a', name: 'Người xem', email: 'viewer@example.invalid' }
  useAuthStore.setState({ user, isAuthenticated: true })
  const date = '2026-11-01T00:00:00.000Z'
  const board: Board = { id: 'board', name: 'Board thử', role: 'Member', workspaceId: 'workspace', lists: [] }
  const cardA = { id: 'card-a', title: 'Thẻ A' }
  const cardB = { id: 'card-b', title: 'Thẻ B' }
  const checklists = vi.spyOn(checklistApi, 'getCardChecklists').mockImplementation(async cardId => ({
    cardId, summary: { totalChecklists: 1, totalItems: 0, completedItems: 0, progressPercentage: 0 },
    checklists: [{ id: `${cardId}-check`, cardId, title: `Checklist ${cardId}`, position: 0, items: [],
      totalItems: 0, completedItems: 0, progressPercentage: 0, createdAt: date, updatedAt: date }],
  }))
  const comments = vi.spyOn(commentApi, 'getCardComments').mockImplementation(async cardId => [{
    id: `${cardId}-comment`, cardId, content: `Bình luận ${cardId}`, isEdited: false, createdAt: date, updatedAt: date,
    author: { id: user.id, fullName: user.name, email: user.email, avatarUrl: null, initials: 'NX' },
  }])
  const view = (card?: BoardCardItem) => <BoardViewCacheProvider>
    {card && <><CardChecklists board={board} card={card} createFormOpen={false} onCreateFormClose={() => {}} />
      <CardComments board={board} card={card} /></>}
  </BoardViewCacheProvider>

  const ui = render(view(cardA))
  await screen.findByText('Checklist card-a')
  await screen.findByText('Bình luận card-a')
  ui.rerender(view())
  ui.rerender(view(cardA))
  expect(screen.getByText('Checklist card-a')).toBeTruthy()
  expect(screen.getByText('Bình luận card-a')).toBeTruthy()
  expect(checklists).toHaveBeenCalledTimes(1)
  expect(comments).toHaveBeenCalledTimes(1)

  ui.rerender(view(cardB))
  expect(screen.queryByText('Checklist card-a')).toBeNull()
  expect(screen.queryByText('Bình luận card-a')).toBeNull()
  await screen.findByText('Checklist card-b')
  await screen.findByText('Bình luận card-b')

  checklists.mockImplementation(() => new Promise(() => {}))
  comments.mockImplementation(() => new Promise(() => {}))
  await act(async () => useAuthStore.setState({ user: { ...user, id: 'viewer-b' } }))
  expect(screen.queryByText('Checklist card-b')).toBeNull()
  expect(screen.queryByText('Bình luận card-b')).toBeNull()
  expect(checklists).toHaveBeenCalledTimes(3)
  expect(comments).toHaveBeenCalledTimes(3)
})
