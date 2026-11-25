// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
import { KanbanCard } from '../components/KanbanCard'
import { ListCardItem } from '../list/ListCardItem'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { readActiveBoard } from '../archive/archiveApi'
import { intentAt, projectMove } from '../dnd/model'
import type { Board } from '../types/board.types'

const cardId = '04600000-0000-4000-8000-000000000021'
const listId = '04600000-0000-4000-8000-000000000022'
const targetId = '04600000-0000-4000-8000-000000000023'
const cover = { id: '04600000-0000-4000-8000-000000000024', cardId, filename: 'cover.png', sizeBytes: 8,
  mimeType: 'image/png', uploadedBy: { id: null, name: 'Synthetic' }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: true }
const initial = (): Board => ({ id: 'board', name: 'Synthetic', workspaceId: 'workspace', role: 'Member', lists: [
  { id: listId, title: 'To do', cards: [] }, { id: targetId, title: 'Doing', cards: [] },
] })
const board = () => useBoardStore.getState().boards[0]
function Views({ openCard = () => {} }: { openCard?: (id: string) => void }) {
  const current = useBoardStore(state => state.boards[0]), list = current.lists.find(item => item.cards.length)!, card = list.cards[0]
  return <CardDetailsContext.Provider value={{ board: current, openCard }}>
    <ul><KanbanCard card={card} boardId={current.id} canUpdate /></ul>
    <ListCardItem card={card} board={current} list={list} />
  </CardDetailsContext.Provider>
}
beforeEach(() => {
  useAuthStore.setState({ isAuthenticated: true, token: `synthetic-${crypto.randomUUID()}` })
  useBoardStore.setState({ boards: [initial()] })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
describe('coverAttachment metadata in Kanban and List', () => {
  it.each(['Enter', ' '] as const)('isolates %j on List image retry and preserves button activation', async key => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ data: { url: 'https://storage.invalid/synthetic-keyboard.png', expiresIn: 300 } })))
    vi.stubGlobal('fetch', fetch)
    useBoardStore.setState({ boards: [{ ...board(), lists: [{ id: listId, title: 'To do', cards: [{ id: cardId,
      title: 'Design', position: 'a0', coverAttachment: { ...cover, mimeType: 'image/png' } }] }] }] })
    const opened = vi.fn()
    render(<Views openCard={opened} />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    fireEvent.error(screen.getAllByAltText('Ảnh bìa: Design')[1])
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    fireEvent.error(screen.getAllByAltText('Ảnh bìa: Design')[1])
    const retry = await screen.findByRole('button', { name: 'Thử tải ảnh lại' })
    retry.focus()
    expect(document.activeElement).toBe(retry)
    // jsdom does not synthesize the native click from keyboard events. Verify
    // default activation stays enabled here; Chrome exercises the native action.
    expect(fireEvent.keyDown(retry, { key })).toBe(true)
    expect(opened).not.toHaveBeenCalled()
    expect(fireEvent.keyUp(retry, { key })).toBe(true)
    fireEvent.click(retry)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
    expect(opened).not.toHaveBeenCalled()
  })
  it('reloads and moves the shared cover, deduplicating URL requests without attachment-list calls', async () => {
    const fetch = vi.fn(async (path: string) => new Response(JSON.stringify({ data: path.includes('/url?')
      ? { url: 'https://storage.invalid/synthetic-cover.png', expiresIn: 300 }
      : { cards: [{ id: cardId, title: 'Design', listId, listTitle: 'To do', position: 'a0', dueDate: null,
        assignees: [], labels: [], coverAttachment: cover }], lists: [{ id: listId, title: 'To do', position: 1 },
        { id: targetId, title: 'Doing', position: 2 }], nextOffset: null } })))
    vi.stubGlobal('fetch', fetch)
    useBoardStore.setState({ boards: [{ ...board(), lists: await readActiveBoard('board') }] })
    const opened = vi.fn(), view = render(<Views openCard={opened} />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    expect(fetch.mock.calls.filter(([path]) => path.includes('/url?'))).toHaveLength(1)
    expect(fetch.mock.calls.some(([path]) => path.endsWith('/attachments'))).toBe(false)
    fireEvent.click(screen.getAllByAltText('Ảnh bìa: Design')[0])
    expect(opened).toHaveBeenCalledWith(cardId)
    await act(async () => { useBoardStore.setState({ boards: [projectMove(board(), intentAt(board(), cardId, targetId, 0)!)!] }) })
    expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2)
    expect(board().lists[1].cards[0].coverAttachment).toEqual(cover)
    view.unmount()
    useBoardStore.setState({ boards: [{ ...board(), lists: await readActiveBoard('board') }] })
    render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    expect(fetch.mock.calls.filter(([path]) => path.includes('/url?'))).toHaveLength(1)
  })
  it('renews a broken URL once, falls back and allows keyboard retry without opening the card', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ data: { url: 'https://storage.invalid/synthetic-fallback.png', expiresIn: 300 } })))
    vi.stubGlobal('fetch', fetch)
    useBoardStore.setState({ boards: [{ ...board(), lists: [{ id: listId, title: 'To do', cards: [{ id: cardId,
      title: 'Design', position: 'a0', coverAttachment: { ...cover, mimeType: 'image/png' } }] }] }] })
    const opened = vi.fn()
    render(<Views openCard={opened} />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    fireEvent.error(screen.getAllByAltText('Ảnh bìa: Design')[0])
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    fireEvent.error(screen.getAllByAltText('Ảnh bìa: Design')[0])
    const retry = await screen.findByRole('button', { name: 'Thử tải ảnh lại' })
    retry.focus(); expect(document.activeElement).toBe(retry)
    fireEvent.click(retry)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
    expect(opened).not.toHaveBeenCalled()
  })
})
