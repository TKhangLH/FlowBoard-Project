import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import { mockApiRequest } from '../../../mock/mockApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import { commentApi } from './commentApi'

const user = { id: 'synthetic-author', name: 'Nguyễn Văn A', email: 'sample@example.invalid' }
const cardId = 'synthetic-comment-card'
const headers = { Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json' }
const board = (role: Board['role'] = 'Member'): Board => ({
  id: 'synthetic-board', name: 'Synthetic board', workspaceId: 'synthetic-workspace', role,
  lists: [{ id: 'synthetic-list', title: 'Cần làm', cards: [{ id: cardId, title: 'Synthetic card' }] }],
})

beforeEach(async () => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
  useAuthStore.setState({ user, token: 'synthetic-token', isAuthenticated: true })
  useBoardStore.setState({ boards: [board()] })
  // Clear only this suite's synthetic comments through the same public mock API.
  for (const comment of await commentApi.getCardComments(cardId)) await commentApi.deleteComment(comment.id)
})
afterEach(() => {
  vi.restoreAllMocks()
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
  useBoardStore.setState({ boards: [] })
})

describe('PBI-018 local mock through the comment API client', () => {
  it.each(['Member', 'Admin'] as const)('%s can create, read, edit and delete their own comment', async role => {
    useBoardStore.setState({ boards: [board(role)] })
    const created = await commentApi.createComment(cardId, '  Nội dung ban đầu  ')
    expect(created).toMatchObject({ cardId, content: 'Nội dung ban đầu', isEdited: false,
      author: { id: user.id, fullName: user.name, email: user.email, avatarUrl: null, initials: 'NA' },
    })
    const getResponse = await mockApiRequest(`/api/cards/${cardId}/comments`, { headers })
    expect(await getResponse.json()).toEqual({ data: [created] })
    const updated = await commentApi.updateComment(created.id, 'Đã cập nhật')
    expect(updated).toMatchObject({ id: created.id, content: 'Đã cập nhật', isEdited: true, createdAt: created.createdAt })
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([updated])
    await expect(commentApi.deleteComment(created.id)).resolves.toEqual({ success: true })
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([])
  })

  it('Observer reads but cannot create, edit or delete even a comment previously authored by them', async () => {
    const own = await commentApi.createComment(cardId, 'Giữ nội dung')
    useBoardStore.setState({ boards: [board('Observer')] })
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([own])
    await expect(commentApi.createComment(cardId, 'Không được gửi')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
    await expect(commentApi.updateComment(own.id, 'Không được sửa')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
    await expect(commentApi.deleteComment(own.id)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([own])
  })

  it('Member cannot edit or delete another author’s comment', async () => {
    const own = await commentApi.createComment(cardId, 'Giữ nội dung')
    useAuthStore.setState({ user: { id: 'synthetic-other', name: 'Trần Thị B', email: 'other@example.invalid' } })
    await expect(commentApi.updateComment(own.id, 'Không được sửa')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
    await expect(commentApi.deleteComment(own.id)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([own])
  })

  it('keeps comments isolated between cards and returns chronological creation order', async () => {
    useBoardStore.setState({ boards: [{ ...board(), lists: [{ ...board().lists[0], cards: [
      { id: cardId, title: 'Card A' }, { id: 'synthetic-card-b', title: 'Card B' },
    ] }] }] })
    const first = await commentApi.createComment(cardId, 'Đầu tiên')
    const second = await commentApi.createComment(cardId, 'Thứ hai')
    await commentApi.createComment('synthetic-card-b', 'Card khác')
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([first, second])
  })

  it('enforces strict content validation in the mock transport itself', async () => {
    for (const body of [{ content: '   ' }, { content: 'x'.repeat(2001) }, { content: 'Valid', authorId: 'spoofed' }]) {
      const response = await mockApiRequest(`/api/cards/${cardId}/comments`, { method: 'POST', headers, body: JSON.stringify(body) })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
    }
    const accepted = await commentApi.createComment(cardId, 'x'.repeat(2000))
    expect(accepted.content).toHaveLength(2000)
  })

  it('returns not-found errors without altering existing comments', async () => {
    const own = await commentApi.createComment(cardId, 'Giữ nội dung')
    await expect(commentApi.getCardComments('missing-card')).rejects.toMatchObject({ status: 404, code: 'CARD_NOT_FOUND' })
    await expect(commentApi.updateComment('missing-comment', 'Nội dung')).rejects.toMatchObject({ status: 404, code: 'COMMENT_NOT_FOUND' })
    await expect(commentApi.deleteComment('missing-comment')).rejects.toMatchObject({ status: 404, code: 'COMMENT_NOT_FOUND' })
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([own])
  })

  it('requires a signed-in user and authorization header without falling back to the demo user', async () => {
    const noHeader = await mockApiRequest(`/api/cards/${cardId}/comments`, {})
    expect(noHeader.status).toBe(401)
    useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
    const noUser = await mockApiRequest(`/api/cards/${cardId}/comments`, { headers })
    expect(noUser.status).toBe(401)
  })
})
