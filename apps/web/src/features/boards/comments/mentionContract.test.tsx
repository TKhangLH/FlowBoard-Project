// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import { commentApi } from './commentApi'
import { CardComments } from './CardComments'
import type { CardCommentDto, CommentMention } from './comment'

const card = { id: 'mention-card', title: 'Synthetic card' }
const board: Board = { id: 'mention-board', name: 'Synthetic board', workspaceId: 'w', role: 'Member', lists: [{ id: 'list', title: 'List', cards: [card] }] }
const user = { id: 'u', name: 'Synthetic', email: 'u@example.invalid' }
const inactive: CommentMention = { userId: null, displayName: 'Người cũ', start: 0, end: '@Người cũ'.length, isActive: false }
const comment: CardCommentDto = { id: 'c', cardId: card.id, content: '@Người cũ', mentions: [inactive], isEdited: false,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  author: { id: user.id, fullName: user.name, email: user.email, avatarUrl: null, initials: 'S' } }
beforeEach(() => {
  useAuthStore.setState({ user, token: 'synthetic', isAuthenticated: true })
  useBoardStore.setState({ boards: [board] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useBoardStore.setState({ boards: [] }) })

describe('mention transport and comment flows', () => {
  it('uses authenticated suggestion endpoint, trims selection offsets, retains response metadata, and sends explicit removal', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const transport = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'b', fullName: 'B' }] })))
    vi.stubGlobal('fetch', transport)
    const controller = new AbortController()
    await expect(commentApi.getMentionSuggestions(card.id, 'Trần', controller.signal)).resolves.toEqual([{ id: 'b', fullName: 'B' }])
    const [path, init] = transport.mock.calls[0]
    expect(path).toBe(`/api/cards/${card.id}/mention-suggestions?q=${encodeURIComponent('Trần')}`)
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer synthetic')
    expect(init.signal).toBe(controller.signal)
    transport.mockResolvedValueOnce(new Response(JSON.stringify({ data: comment })))
    await expect(commentApi.createComment(card.id, '  @Người cũ  ', [{ userId: null, start: 2, end: 2 + inactive.end }])).resolves.toEqual(comment)
    expect(JSON.parse(transport.mock.calls[1][1].body)).toEqual({ content: '@Người cũ', mentions: [{ userId: null, start: 0, end: inactive.end }] })
    transport.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ...comment, mentions: [] } })))
    await commentApi.updateComment('c', '@Người cũ', [])
    expect(JSON.parse(transport.mock.calls[2][1].body)).toEqual({ content: '@Người cũ', mentions: [] })
  })
  it('mock filters Board members, retains repeated and duplicate-name selections, removes mentions, rejects Observer', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    const suggestions = await commentApi.getMentionSuggestions(card.id, 'Trần')
    expect(suggestions).toHaveLength(2)
    expect(suggestions[0].id).not.toBe(suggestions[1].id)
    const token = '@' + suggestions[0].fullName
    const content = token + ' ' + token
    const selections = [{ userId: suggestions[0].id, start: 0, end: token.length },
      { userId: suggestions[0].id, start: token.length + 1, end: content.length }]
    const created = await commentApi.createComment(card.id, content, selections)
    expect(created.mentions?.map(m => m.userId)).toEqual(selections.map(m => m.userId))
    const updated = await commentApi.updateComment(created.id, content, [])
    expect(updated.mentions).toEqual([])
    useBoardStore.setState({ boards: [{ ...board, role: 'Observer' }] })
    await expect(commentApi.getMentionSuggestions(card.id, '')).rejects.toMatchObject({ status: 403 })
    await expect(commentApi.createComment(card.id, '@B', [])).rejects.toMatchObject({ status: 403 })
  })
  it('keeps inactive selections while editing, shifts them and preserves the draft on API error', async () => {
    vi.spyOn(commentApi, 'getCardComments').mockResolvedValue([comment])
    const update = vi.spyOn(commentApi, 'updateComment').mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(comment)
    render(<CardComments board={board} card={card} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }))
    const input = screen.getByLabelText('Nội dung chỉnh sửa bình luận') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '😀 ' + comment.content } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    await screen.findByRole('alert')
    expect(input.value).toBe('😀 ' + comment.content)
    expect(update).toHaveBeenLastCalledWith(comment.id, input.value, [{ ...inactive, start: 3, end: inactive.end + 3 }])
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    await waitFor(() => expect(screen.queryByLabelText('Nội dung chỉnh sửa bình luận')).toBeNull())
  })
  it('creates explicit selection and clears deleted mention metadata through the shared input', async () => {
    vi.spyOn(commentApi, 'getCardComments').mockResolvedValue([])
    vi.spyOn(commentApi, 'getMentionSuggestions').mockResolvedValue([{ id: 'b', fullName: 'B' }])
    const create = vi.spyOn(commentApi, 'createComment').mockRejectedValue(new TypeError('network'))
    render(<CardComments board={board} card={card} />)
    await screen.findByText('Chưa có bình luận.')
    const input = screen.getByLabelText('Viết bình luận') as HTMLTextAreaElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '@' } })
    fireEvent.click(await screen.findByRole('option'))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    await screen.findByRole('alert')
    expect(create).toHaveBeenLastCalledWith(card.id, '@B ', [{ userId: 'b', displayName: 'B', start: 0, end: 2, isActive: true }])
    fireEvent.change(input, { target: { value: 'Plain' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2))
    expect(create).toHaveBeenLastCalledWith(card.id, 'Plain', [])
  })
  it('never mounts mention input or requests suggestions for Observer, including after permission changes', async () => {
    vi.spyOn(commentApi, 'getCardComments').mockResolvedValue([comment])
    const suggestions = vi.spyOn(commentApi, 'getMentionSuggestions')
    const view = render(<CardComments board={{ ...board, role: 'Observer' }} card={card} />)
    await screen.findByText(comment.content)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(suggestions).not.toHaveBeenCalled()
    view.rerender(<CardComments board={board} card={card} />)
    fireEvent.focus(screen.getByLabelText('Viết bình luận'))
    fireEvent.change(screen.getByLabelText('Viết bình luận'), { target: { value: '@' } })
    view.rerender(<CardComments board={{ ...board, role: 'Observer' }} card={card} />)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(suggestions).not.toHaveBeenCalled()
  })
})
