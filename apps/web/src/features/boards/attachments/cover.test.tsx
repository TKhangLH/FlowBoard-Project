// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { readActiveBoard } from '../archive/archiveApi'
import { refreshBoardCovers } from './coverData'
import { getAttachmentUrl } from './attachmentUrls'
import { initialAttachmentState, useAttachmentStore } from './attachmentStore'
import { KanbanCard } from '../components/KanbanCard'
import { ListCardItem } from '../list/ListCardItem'
import { intentAt, projectMove } from '../dnd/model'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import type { Attachment } from './attachment'
import type { Board } from '../types/board.types'

const cardId = '04600000-0000-4000-8000-000000000001'
const listId = '04600000-0000-4000-8000-000000000002'
const otherListId = '04600000-0000-4000-8000-000000000003'
const cover: Attachment = { id: '04600000-0000-4000-8000-000000000004', cardId, filename: 'cover.png',
  sizeBytes: 8, mimeType: 'image/png', uploadedBy: { id: null, name: 'Demo' },
  createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: true }
const initial = (): Board => ({ id: 'cover-board', name: 'Demo', workspaceId: 'demo', role: 'Member', lists: [
  { id: listId, title: 'To do', cards: [{ id: cardId, title: 'Design', position: 'a0' }] }, { id: otherListId, title: 'Doing', cards: [] },
] })
const board = () => useBoardStore.getState().boards[0]
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
function page(image: Attachment | null = cover) {
  return { data: { cards: [{ id: cardId, title: 'Design', listId, listTitle: 'To do', position: 'a0', dueDate: null, assignees: [], labels: [], coverAttachment: image }],
    lists: [{ id: listId, title: 'To do', position: 1 }, { id: otherListId, title: 'Doing', position: 2 }], nextOffset: null } }
}
function Views({ openCard = () => {} }: { openCard?: (id: string) => void }) {
  const current = useBoardStore(state => state.boards[0])
  const list = current.lists.find(item => item.cards.length)!, card = list.cards[0]
  return <CardDetailsContext.Provider value={{ board: current, openCard }}>
    <ul><KanbanCard card={card} boardId={current.id} canUpdate /></ul>
    <ListCardItem card={card} list={list} board={current} />
  </CardDetailsContext.Provider>
}
const withCover = () => useBoardStore.setState({ boards: [{ ...board(), lists: [
  { ...board().lists[0], cards: [{ ...board().lists[0].cards[0], coverAttachment: cover }] }, board().lists[1],
] }] })
beforeEach(() => {
  useAuthStore.setState({ isAuthenticated: true, token: `synthetic-${crypto.randomUUID()}` })
  useBoardStore.setState({ boards: [initial()] })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('shared cover metadata and signed URLs', () => {
  it('keeps cover A in both views while GET reconciles a 404 for missing attachment B', async () => {
    const b: Attachment = { ...cover, id: '04600000-0000-4000-8000-000000000005', isCover: false }
    let reads = 0, finish!: (value: Response) => void
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url, init) => {
      if (init?.method === 'PUT') return new Response(JSON.stringify({ code: 'ATTACHMENT_NOT_FOUND', message: 'Synthetic missing B' }), { status: 404 })
      if (String(url).includes('/boards/')) return json(page())
      if (String(url).includes('/url?')) return json({ data: { url: 'https://fixtures.invalid/cover-a.png', expiresIn: 300 } })
      if (++reads === 1) return json({ data: { attachments: [cover, b], coverAttachment: cover } })
      return new Promise<Response>(resolve => { finish = resolve })
    })
    vi.stubGlobal('fetch', fetch)
    await useAttachmentStore.getState().load('cover-board', cardId)
    render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    let mutation!: Promise<boolean>
    await act(async () => { mutation = useAttachmentStore.getState().mutate('cover-board', cardId, { kind: 'cover', attachmentId: b.id }) })
    await waitFor(() => expect(reads).toBe(2))
    expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2)
    expect(board().lists[0].cards[0].coverAttachment).toEqual(cover)
    await act(async () => { finish(json({ data: { attachments: [cover], coverAttachment: cover } })); expect(await mutation).toBe(false) })
    expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2)
    expect(useAttachmentStore.getState().cards[cardId].data?.attachments).toEqual([cover])
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
  })
  it('applies cover metadata even when the collection request first refreshes an expired access token', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(json({ data: { accessToken: 'renewed-synthetic-cover-session' } }))
      .mockResolvedValueOnce(json(page()))
    vi.stubGlobal('fetch', fetch)
    await refreshBoardCovers('cover-board')
    expect(board().lists[0].cards[0].coverAttachment).toEqual(cover)
    expect(fetch.mock.calls[1][0]).toBe('/api/auth/refresh')
  })
  it('maps cover from Board list responses into Kanban/List and preserves it during movement and data reload', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async url => String(url).includes('/url?')
      ? json({ data: { url: 'https://fixtures.invalid/cover.png', expiresIn: 300 } }) : json(page()))
    vi.stubGlobal('fetch', fetch)
    useBoardStore.setState({ boards: [{ ...board(), lists: await readActiveBoard('cover-board') }] })
    const view = render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    await act(async () => { useBoardStore.setState({ boards: [projectMove(board(), intentAt(board(), cardId, otherListId, 0)!)!] }) })
    expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2)
    expect(board().lists[1].cards[0].coverAttachment).toEqual(cover)
    view.unmount()
    useBoardStore.setState({ boards: [{ ...initial(), lists: await readActiveBoard('cover-board') }] })
    render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    expect(screen.getAllByAltText('Ảnh bìa: Design').every(image => image.getAttribute('src') === 'https://fixtures.invalid/cover.png')).toBe(true)
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('/boards/cover-board/cards?'))).toHaveLength(2)
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('/url?download=false'))).toHaveLength(1)
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/attachments'))).toBe(false)
  })
  it('deduplicates preview URL requests, renews at TTL and shows a fallback after one failed renewal', async () => {
    let now = Date.now(), count = 0
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    withCover()
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () =>
      json({ data: { url: `https://fixtures.invalid/cover-${++count}.png`, expiresIn: 300 } }))
    vi.stubGlobal('fetch', fetch)
    const view = render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    expect(fetch).toHaveBeenCalledOnce()
    now += 300000
    await getAttachmentUrl(cardId, cover.id, false, new AbortController().signal)
    expect(fetch).toHaveBeenCalledTimes(2)
    view.unmount()
    render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    fireEvent.error(screen.getAllByAltText('Ảnh bìa: Design')[0])
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    fireEvent.error(screen.getAllByAltText('Ảnh bìa: Design')[0])
    expect(await screen.findByRole('img', { name: 'Ảnh bìa: Design: không tải được ảnh' })).toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(3)
  })
  it('does not overwrite a newer cover removal when a Board read arrives late', async () => {
    withCover()
    useAttachmentStore.setState({ cards: { [cardId]: { ...initialAttachmentState,
      data: { cardId, attachments: [cover], coverAttachment: cover } } } })
    let resolve!: (value: Response) => void, boardReads = 0
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url, init) => {
      if (String(url).includes('/boards/')) {
        if (++boardReads === 1) return new Promise(done => { resolve = done })
        return json(page(null))
      }
      if (init?.method === 'DELETE') return json({ data: null })
      return json({ data: { attachments: [{ ...cover, isCover: false }], coverAttachment: null } })
    })
    vi.stubGlobal('fetch', fetch)
    const request = refreshBoardCovers('cover-board')
    expect(await useAttachmentStore.getState().mutate('cover-board', cardId, { kind: 'cover', attachmentId: null })).toBe(true)
    expect(board().lists[0].cards[0].coverAttachment).toBeNull()
    resolve(json(page()))
    await request
    expect(board().lists[0].cards[0].coverAttachment).toBeNull()
    expect(useAttachmentStore.getState().cards[cardId].data?.attachments).toHaveLength(1)
  })
  it('keeps opening details and inline title editing available when a cover is present', async () => {
    withCover()
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(json({ data: { url: 'https://fixtures.invalid/cover.png', expiresIn: 300 } })))
    const openCard = vi.fn()
    render(<Views openCard={openCard} />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    const image = screen.getAllByAltText('Ảnh bìa: Design')[0]
    expect(image.getAttribute('draggable')).toBe('false')
    fireEvent.click(image)
    expect(openCard).toHaveBeenCalledWith(cardId)
    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa tiêu đề thẻ Design' }))
    expect(screen.getByRole('textbox', { name: 'Đổi tiêu đề thẻ Design' })).toBeTruthy()
  })
  it('requests a new URL after an account/session change instead of reusing the previous cache', async () => {
    withCover()
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json({ data: { url: 'https://fixtures.invalid/cover.png', expiresIn: 300 } }))
    vi.stubGlobal('fetch', fetch)
    render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Design')).toHaveLength(2))
    expect(fetch).toHaveBeenCalledOnce()
    await act(async () => useAuthStore.setState({ token: 'synthetic-different-session' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })
})
