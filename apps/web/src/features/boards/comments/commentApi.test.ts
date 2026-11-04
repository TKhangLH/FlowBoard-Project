import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { commentApi } from './commentApi'
import type { CardCommentDto } from './comment'

const cardId = '11111111-1111-4111-8111-111111111111'
const comment: CardCommentDto = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', cardId, content: 'Bình luận mẫu', isEdited: false,
  createdAt: '2026-01-01T03:00:00.000Z', updatedAt: '2026-01-01T03:00:00.000Z',
  author: { id: 'synthetic-user', fullName: 'Người dùng mẫu', email: 'sample@example.invalid', avatarUrl: null, initials: 'NM' },
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})

beforeEach(() => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: { id: 'synthetic-user', name: 'Người dùng mẫu', email: 'sample@example.invalid' }, token: 'synthetic-token', isAuthenticated: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
})

describe('PBI-018 HTTP contract through the shared API client', () => {
  it('reads GET data as CardCommentDto[] and sends authenticated POST/PATCH/DELETE', async () => {
    const updated = { ...comment, content: 'Nội dung mới', isEdited: true }
    const transport = vi.fn()
      .mockResolvedValueOnce(json({ data: [comment] }))
      .mockResolvedValueOnce(json({ data: comment }, 201))
      .mockResolvedValueOnce(json({ data: updated }))
      .mockResolvedValueOnce(json({ data: { success: true }, message: 'Đã xóa bình luận thành công.' }))
    vi.stubGlobal('fetch', transport)
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([comment])
    await expect(commentApi.createComment(cardId, '  Bình luận mẫu  ')).resolves.toEqual(comment)
    await expect(commentApi.updateComment(comment.id, '  Nội dung mới  ')).resolves.toEqual(updated)
    await expect(commentApi.deleteComment(comment.id)).resolves.toEqual({ success: true })
    expect(transport.mock.calls.map(([path, init]) => [path, init.method])).toEqual([
      [`/api/cards/${cardId}/comments`, 'GET'], [`/api/cards/${cardId}/comments`, 'POST'],
      [`/api/comments/${comment.id}`, 'PATCH'], [`/api/comments/${comment.id}`, 'DELETE'],
    ])
    for (const [, init] of transport.mock.calls) {
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer synthetic-token')
      expect(init.credentials).toBe('include')
    }
    expect(JSON.parse(transport.mock.calls[1][1].body)).toEqual({ content: 'Bình luận mẫu' })
    expect(JSON.parse(transport.mock.calls[2][1].body)).toEqual({ content: 'Nội dung mới' })
    expect(new Headers(transport.mock.calls[1][1].headers).get('Content-Type')).toBe('application/json')
    expect(new Headers(transport.mock.calls[2][1].headers).get('Content-Type')).toBe('application/json')
    expect(transport.mock.calls[3][1].body).toBeUndefined()
  })

  it.each([[400, 'VALIDATION_ERROR'], [403, 'FORBIDDEN'], [404, 'COMMENT_NOT_FOUND'], [500, 'INTERNAL_ERROR']])(
    'preserves error code and message for HTTP %s', async (status, code) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: { code, message: 'Synthetic failure' } }, status as number)))
      await expect(commentApi.updateComment(comment.id, 'Nội dung mới')).rejects.toMatchObject({ status, code, message: 'Synthetic failure' })
    },
  )

  it('refreshes an expired token and retries GET without changing its envelope', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(json({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }, 401))
      .mockResolvedValueOnce(json({ data: { accessToken: 'synthetic-refreshed' } }))
      .mockResolvedValueOnce(json({ data: [comment] }))
    vi.stubGlobal('fetch', transport)
    await expect(commentApi.getCardComments(cardId)).resolves.toEqual([comment])
    expect(transport.mock.calls.map(([path]) => path)).toEqual([
      `/api/cards/${cardId}/comments`, '/api/auth/refresh', `/api/cards/${cardId}/comments`,
    ])
    expect(new Headers(transport.mock.calls[2][1].headers).get('Authorization')).toBe('Bearer synthetic-refreshed')
    expect(useAuthStore.getState().token).toBe('synthetic-refreshed')
  })

  it('also reads the flat error shape returned by the comments route', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'FORBIDDEN', message: 'Synthetic permission error' }, 403)))
    await expect(commentApi.updateComment(comment.id, 'Nội dung mới')).rejects.toMatchObject({
      status: 403, code: 'FORBIDDEN', message: 'Synthetic permission error',
    })
  })

  it('clears the session after a final 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }, 401)))
    await expect(commentApi.getCardComments(cardId)).rejects.toMatchObject({ status: 401 })
    expect(useAuthStore.getState()).toMatchObject({ user: null, token: null, isAuthenticated: false })
  })

  it.each([[], { data: { comments: [comment] } }, { data: [{ ...comment, author: null }] }])(
    'rejects a malformed GET response', async response => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(response)))
      await expect(commentApi.getCardComments(cardId)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    },
  )

  it('rejects an unsuccessful DELETE payload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ data: { success: false } })))
    await expect(commentApi.deleteComment(comment.id)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it.each(['   ', 'x'.repeat(2001)])('rejects invalid create/update content before transport', async content => {
    const transport = vi.fn()
    vi.stubGlobal('fetch', transport)
    await expect(commentApi.createComment(cardId, content)).rejects.toThrow()
    await expect(commentApi.updateComment(comment.id, content)).rejects.toThrow()
    expect(transport).not.toHaveBeenCalled()
  })
})
