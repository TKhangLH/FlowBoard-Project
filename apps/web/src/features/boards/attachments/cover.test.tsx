// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { readActiveBoard } from '../archive/archiveApi'
import { refreshBoardCovers } from './coverData'
import { KanbanCard } from '../components/KanbanCard'
import { ListCardItem } from '../list/ListCardItem'
import { intentAt, projectMove } from '../dnd/model'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import type { Board } from '../types/board.types'

const cardId = '04600000-0000-4000-8000-000000000001'
const listId = '04600000-0000-4000-8000-000000000002'
const otherListId = '04600000-0000-4000-8000-000000000003'
const cover = { attachmentId: 'attachment', url: 'https://fixtures.invalid/cover.png', expiresAt: null }
const initial = (): Board => ({ id: 'cover-board', name: 'Demo', workspaceId: 'demo', role: 'Member', lists: [
  { id: listId, title: 'To do', cards: [{ id: cardId, title: 'Design', position: 'a0' }] }, { id: otherListId, title: 'Doing', cards: [] },
] })
const board = () => useBoardStore.getState().boards[0]
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
function page(image = cover) {
  return { data: { cards: [{ id: cardId, title: 'Design', listId, listTitle: 'To do', position: 'a0', dueDate: null, assignees: [], labels: [], cover: image }],
    lists: [{ id: listId, title: 'To do', position: 1 }, { id: otherListId, title: 'Doing', position: 2 }], nextOffset: null } }
}
function Views({ openCard = () => {} }: { openCard?: (id: string) => void }) {
  const current = useBoardStore(state => state.boards[0])
  const list = current.lists.find(item => item.cards.length)!
  const card = list.cards[0]
  return <CardDetailsContext.Provider value={{ board: current, openCard }}>
    <ul><KanbanCard card={card} boardId={current.id} canUpdate /></ul>
    <ListCardItem card={card} list={list} board={current} />
  </CardDetailsContext.Provider>
}
beforeEach(() => {
  useAuthStore.setState({ isAuthenticated: true, token: `synthetic-${crypto.randomUUID()}` })
  useBoardStore.setState({ boards: [initial()] })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
describe('shared cover data', () => {
  it('applies renewed cover URLs even when the collection request first refreshes an expired access token', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(json({ data: { accessToken: 'renewed-synthetic-cover-session' } }))
      .mockResolvedValueOnce(json(page()))
    vi.stubGlobal('fetch', fetch)
    await refreshBoardCovers('cover-board')
    expect(board().lists[0].cards[0].cover).toEqual(cover)
    expect(fetch.mock.calls[1][0]).toBe('/api/auth/refresh')
  })
  it('maps cover from Board list responses into Kanban/List and preserves it during movement and data reload', async () => {
    const fetch = vi.fn(async (_url: RequestInfo | URL) => json(page()))
    vi.stubGlobal('fetch', fetch)
    const lists = await readActiveBoard('cover-board')
    useBoardStore.setState({ boards: [{ ...board(), lists }] })
    const view = render(<Views />)
    expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2)
    await act(async () => {
      const intent = intentAt(board(), cardId, otherListId, 0)!
      useBoardStore.setState({ boards: [projectMove(board(), intent)!] })
    })
    expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2)
    view.unmount()
    const reloaded = await readActiveBoard('cover-board')
    useBoardStore.setState({ boards: [{ ...initial(), lists: reloaded }] })
    render(<Views />)
    expect(screen.getAllByAltText('Ảnh bìa: Design').every(image => image.getAttribute('src') === cover.url)).toBe(true)
    expect(fetch.mock.calls.every(([url]) => String(url).includes('/boards/cover-board/cards?'))).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('deduplicates expired cover refreshes per Board and shows a fallback for broken images', async () => {
    const expired = { ...cover, expiresAt: '2020-01-01T00:00:00.000Z' }
    useBoardStore.setState({ boards: [{ ...board(), lists: [{ ...board().lists[0], cards: [{ ...board().lists[0].cards[0], cover: expired }] }] }] })
    const fetch = vi.fn(async () => json(page()))
    vi.stubGlobal('fetch', fetch)
    render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    expect(fetch).toHaveBeenCalledOnce()
    fireEvent.error(screen.getAllByAltText('Ảnh bìa: Design')[0])
    expect(screen.getByRole('img', { name: 'Ảnh bìa: Design: không tải được ảnh' })).toBeTruthy()
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('does not overwrite a newer cover mutation when a Board URL refresh arrives late', async () => {
    let resolve!: (value: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise(done => { resolve = done })))
    const request = refreshBoardCovers('cover-board')
    useBoardStore.setState({ boards: [{ ...board(), lists: [{ ...board().lists[0], cards: [{ ...board().lists[0].cards[0], cover: null }] }] }] })
    resolve(json(page()))
    await request
    expect(board().lists[0].cards[0].cover).toBeNull()
  })
  it('keeps opening details and inline title editing available when a cover is present', () => {
    useBoardStore.setState({ boards: [{ ...board(), lists: [{ ...board().lists[0], cards: [{ ...board().lists[0].cards[0], cover }] }] }] })
    const openCard = vi.fn()
    render(<Views openCard={openCard} />)
    const image = screen.getAllByAltText('Ảnh bìa: Design')[0]
    expect(image.getAttribute('draggable')).toBe('false')
    fireEvent.click(image)
    expect(openCard).toHaveBeenCalledWith(cardId)
    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa tiêu đề thẻ Design' }))
    expect(screen.getByRole('textbox', { name: 'Đổi tiêu đề thẻ Design' })).toBeTruthy()
  })
})
