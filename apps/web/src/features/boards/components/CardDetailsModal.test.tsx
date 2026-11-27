// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardDetailsModal } from './CardDetailsModal'
import { KanbanBoard } from './KanbanBoard'
import type { Board, BoardCardItem } from '../types/board.types'
import * as dataMode from '../../../dataMode'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { InvitationDestination } from '../../invitations/InvitationDestination'
import { invitationApi } from '../../invitations/invitationApi'
import { navigateSearchItem } from '../../search/searchNavigation'
import { uuid } from '../../search/__tests__/fixtures'

vi.mock('../archive/archiveStore', () => {
  const useArchiveStore = Object.assign(
    (selector?: (state: { boards: Record<string, unknown> }) => unknown) =>
      selector ? selector({ boards: {} }) : { boards: {} },
    { getState: () => ({ boards: {}, refresh: vi.fn() }) },
  )
  return {
    useArchiveState: () => ({ data: null }),
    useArchiveStore,
  }
})
vi.mock('../checklists/CardChecklists', () => ({ CardChecklists: () => null }))
vi.mock('../due-date/CardDueDate', () => ({ CardDueDate: () => null }))
vi.mock('../assignees/CardMembers', () => ({ CardMembers: () => null }))
vi.mock('../labels/CardLabels', () => ({ CardLabels: () => null }))
vi.mock('./CardActivity', () => ({ CardActivity: () => null }))
vi.mock('./CardSidebar', () => ({ CardSidebar: () => <aside aria-label="Thao tác với thẻ" /> }))
vi.mock('../hooks/useBoardSocket', () => ({ useBoardSocket: () => undefined }))

const savedShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const savedClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')

const board: Board = {
  id: 'board-1',
  name: 'Bảng',
  workspaceId: 'workspace-1',
  lists: [{ id: 'list-1', title: 'Việc cần làm', cards: [] }],
}
const card: BoardCardItem = { id: 'card-1', title: 'Thẻ thử nghiệm' }

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) { this.open = true },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) { this.open = false },
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  if (savedShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', savedShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (savedClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', savedClose)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

describe('CardDetailsModal responsive layout', () => {
  it('keeps content and sidebar in one column at 360px', () => {
    const { container } = render(<CardDetailsModal board={board} card={card} onClose={() => { }} />)
    const dialog = screen.getByRole('dialog')
    const layout = container.querySelector('.flow-modal__panel > div.flex.flex-col')

    expect(window.innerWidth).toBe(360)
    expect(dialog).toBeTruthy()
    expect(layout?.classList.contains('flex-col')).toBe(true)
    expect(layout?.classList.contains('md:flex-row')).toBe(true)
    expect(layout?.querySelector('main')?.parentElement).toBe(layout)
    expect(layout?.querySelector('aside')?.parentElement).toBe(layout)
  })

  it('focuses the close control instead of the card title on open', () => {
    render(<CardDetailsModal board={board} card={{ ...card, description: '' }} onClose={() => { }} />)

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đóng cửa sổ' }))
  })

  it('opens the same saved-description modal by clicking the card surface', () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    const savedCard = { ...card, description: '**Mô tả dùng chung**' }
    const savedBoard = { ...board, role: 'Member' as const, lists: [{ ...board.lists[0], cards: [savedCard] }] }
    useBoardStore.setState({ boards: [savedBoard], currentBoardId: savedBoard.id })
    render(<KanbanBoard board={savedBoard} onBack={() => { }} />)

    const cardSurface = screen.getByText(savedCard.title).closest('[data-card-id]')
    expect(cardSurface).not.toBeNull()
    fireEvent.click(cardSurface!)

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Mô tả dùng chung').tagName).toBe('STRONG')
    expect(screen.queryByRole('button', { name: /Mở chi tiết thẻ/ })).toBeNull()
  })

  it('opens a search result with the full saved description from the Board API', async ({ onTestFinished }) => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))
    const originalLocation = window.location.href
    const originalAuth = useAuthStore.getState()
    const originalBoardState = useBoardStore.getState()
    onTestFinished(() => {
      window.history.replaceState(null, '', originalLocation)
      useAuthStore.setState(originalAuth)
      useBoardStore.setState(originalBoardState)
    })
    const user = { id: uuid(10), name: 'Synthetic', email: 'synthetic@example.test' }
    useAuthStore.setState({ user, token: 'synthetic', isAuthenticated: true })
    useBoardStore.setState({ boards: [], currentBoardId: null })
    const openingText = 'Khởi tạo dự án mẫu.'
    const finalText = 'Nội dung cuối chỉ có trong mô tả đầy đủ.'
    const description = `${openingText.repeat(12)}\n\n**${finalText}**`
    const cardHit = { type: 'card' as const, id: uuid(2), title: 'Thẻ tìm thấy', boardId: uuid(1), boardName: 'Board mẫu',
      listId: uuid(3), listName: 'Việc cần làm', descriptionSnippet: description.slice(0, 200) }
    vi.spyOn(invitationApi, 'board').mockResolvedValue({ id: cardHit.boardId, name: cardHit.boardName })
    vi.spyOn(invitationApi, 'members').mockResolvedValue([{ ...user, fullName: user.name, role: 'Member' }])
    vi.stubGlobal('fetch', vi.fn(async (path: string) => {
      const url = new URL(path, window.location.origin)
      if (url.pathname !== `/api/boards/${cardHit.boardId}/cards`) return Response.json({ data: [] })
      const savedCard = {
        id: cardHit.id, title: cardHit.title, listId: cardHit.listId, listTitle: cardHit.listName,
        position: 'a0', dueDate: null, assignees: [], labels: [],
        ...(url.searchParams.get('includeDescription') === 'true' ? { description } : {}),
      }
      return Response.json({ data: {
        cards: [savedCard], lists: [{ id: cardHit.listId, title: cardHit.listName, position: 0 }], nextOffset: null,
      } })
    }))

    await act(async () => {
      navigateSearchItem(cardHit)
      render(<InvitationDestination scope={{ type: 'board', id: cardHit.boardId }} cardId={cardHit.id} />)
    })

    const dialog = await screen.findByRole('dialog', { name: `Chi tiết thẻ: ${cardHit.title}` })
    const details = within(dialog).getByRole('region', { name: 'Mô tả' })
    expect(within(details).getByText(finalText).tagName).toBe('STRONG')
    expect(within(details).queryByText('Chưa có mô tả.')).toBeNull()
  })

  it('edits, previews, saves, and updates the description in the board store', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    const savedCard = { ...card }
    const savedBoard = { ...board, role: 'Member' as const, lists: [{ ...board.lists[0], cards: [savedCard] }] }
    useBoardStore.setState({ boards: [savedBoard], currentBoardId: savedBoard.id })
    render(<CardDetailsModal board={savedBoard} card={savedCard} onClose={() => { }} />)

    expect(screen.queryByText('Chưa có dữ liệu mô tả cho thẻ này.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mô tả chi tiết hơn...' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Mô tả Markdown' }), {
      target: { value: '**Mô tả mới**' },
    })
    fireEvent.click(screen.getByRole('tab', { name: 'Xem trước' }))
    expect(screen.getByText('Mô tả mới').tagName).toBe('STRONG')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))

    await waitFor(() => {
      expect(useBoardStore.getState().getBoardById(savedBoard.id)?.lists[0].cards[0].description)
        .toBe('**Mô tả mới**')
    })
  })
})
