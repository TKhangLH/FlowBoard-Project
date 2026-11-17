// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import { KanbanBoard } from '../components/KanbanBoard'
import { CardDetailModal } from '../components/CardDetailModal'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import type { Board } from '../types/board.types'
import * as api from '../../../api'
import * as dataMode from '../../../dataMode'

const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
const source = '# Mô tả gốc\n\nNội dung tiếng Việt.'
const draft = '    # Đây là code  \n\n```ts\n  const value = 1;  \n```\n\n- [x] Đã làm\n\n[Link](https://outside.example)'
const initialBoard = (): Board => ({ id: 'detail-board', workspaceId: 'synthetic-workspace', name: 'Bảng thử nghiệm', role: 'Member',
  lists: [{ id: 'detail-list', title: 'Cần làm', cards: [
    { id: 'alpha', title: 'Thẻ Alpha', description: source },
    { id: 'beta', title: 'Thẻ Beta', description: '**Mô tả Beta**' },
    { id: 'unknown', title: 'Thẻ chưa tải' },
    { id: 'null', title: 'Thẻ null', description: null },
    { id: 'empty', title: 'Thẻ rỗng', description: '' },
  ] }] })

function LiveBoard() {
  const board = useBoardStore(state => state.boards[0])
  return <KanbanBoard board={board} onBack={() => {}} />
}

function open(title = 'Thẻ Alpha') {
  const trigger = screen.getByRole('button', { name: `Mở chi tiết thẻ ${title}` })
  trigger.focus()
  fireEvent.click(trigger)
  return trigger
}
function edit(value?: string) {
  fireEvent.click(screen.getByRole('tab', { name: 'Edit' }))
  const textarea = screen.getByRole('textbox', { name: 'Mô tả Markdown' }) as HTMLTextAreaElement
  if (value !== undefined) fireEvent.change(textarea, { target: { value } })
  return textarea
}
function close() { fireEvent.click(screen.getByRole('button', { name: 'Đóng chi tiết thẻ' })) }
function setRole(role: unknown) {
  act(() => useBoardStore.setState(state => ({ boards: state.boards.map(board => ({ ...board, role: role as Board['role'] })) })))
}

beforeEach(() => {
  // This suite checks UI-only Markdown drafts; Archive has its own integration tests.
  vi.spyOn(useArchiveStore.getState(), 'refresh').mockResolvedValue()
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useBoardStore.setState({ boards: [initialBoard()], currentBoardId: 'detail-board', simulateCardError: false })
  // jsdom has no native modal behavior; browser tests verify focus trapping/Escape.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open') } })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const [name, descriptor] of [['showModal', originalShow], ['close', originalClose]] as const) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor)
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name)
  }
})

describe('Card Detail UI-only Markdown draft', () => {
  it('stays open after StrictMode reopens the native dialog and a queued cleanup close event arrives', () => {
    render(<StrictMode><LiveBoard /></StrictMode>)
    open()
    const dialog = screen.getByRole('dialog', { name: 'Thẻ Alpha' })
    fireEvent(dialog, new Event('close'))
    expect(screen.getByRole('dialog', { name: 'Thẻ Alpha' })).toBe(dialog)
    expect(dialog.hasAttribute('open')).toBe(true)
    close()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the selected card, focuses close, handles native cancel and restores the opener', () => {
    render(<LiveBoard />)
    const trigger = open('Thẻ Beta')
    const dialog = screen.getByRole('dialog', { name: 'Thẻ Beta' })
    expect(within(dialog).getByText('Mô tả Beta').tagName).toBe('STRONG')
    expect(within(dialog).queryByText('Mô tả gốc')).toBeNull()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Đóng chi tiết thẻ' }))
    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps Markdown, indentation and trailing spaces across Edit/Preview without a length limit or fake save', () => {
    render(<LiveBoard />); open()
    const textarea = edit(draft)
    expect(textarea.value).toBe(draft)
    expect(textarea.hasAttribute('maxlength')).toBe(false)
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }))
    const panel = screen.getByRole('tabpanel', { name: 'Preview' })
    expect(within(panel).getAllByRole('region', { name: 'Khối mã trong mô tả thẻ' })[1].textContent).toBe('  const value = 1;  \n')
    expect((within(panel).getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
    expect(within(panel).getByRole('link', { name: 'Link' }).getAttribute('rel')).toBe('noopener noreferrer')
    expect(screen.getByText('Thay đổi chưa được lưu. Đóng chi tiết sẽ bỏ bản nháp.')).toBeTruthy()
    expect(edit().value).toBe(draft)
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /^Lưu/ })).toBeNull()
  })

  it('supports tab navigation by arrows, Home and End', () => {
    render(<LiveBoard />); open()
    const preview = screen.getByRole('tab', { name: 'Preview' })
    preview.focus()
    fireEvent.keyDown(preview, { key: 'ArrowLeft' })
    const editTab = screen.getByRole('tab', { name: 'Edit' })
    expect(editTab.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(editTab)
    fireEvent.keyDown(editTab, { key: 'End' })
    expect(preview.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(preview, { key: 'Home' })
    expect(editTab.getAttribute('aria-selected')).toBe('true')
  })

  it('wraps Tab and Shift+Tab within the modal controls', () => {
    render(<LiveBoard />); open()
    const first = screen.getByRole('button', { name: 'Đóng chi tiết thẻ' })
    const last = screen.getByRole('button', { name: 'Hủy chỉnh sửa' })
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
  })

  it('cancels to the original source and drops drafts when closing, reopening or selecting another card', () => {
    render(<LiveBoard />); open(); edit(draft)
    fireEvent.click(screen.getByRole('button', { name: 'Hủy chỉnh sửa' }))
    expect(screen.getByRole('heading', { name: 'Mô tả gốc' })).toBeTruthy()
    expect(edit().value).toBe(source)
    edit('Bản nháp bị bỏ'); close(); open('Thẻ Beta')
    expect(edit().value).toBe('**Mô tả Beta**')
    close(); open()
    expect(edit().value).toBe(source)
  })

  it('resets immediately when the selected card prop changes without unmounting the public component', () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    const [alpha, beta] = initialBoard().lists[0].cards
    const props = { role: 'Member', returnFocusTo: trigger, onClose: vi.fn() }
    const view = render(<CardDetailModal {...props} card={alpha} />)
    edit(draft)
    view.rerender(<CardDetailModal {...props} card={beta} />)
    expect(screen.getByRole('dialog', { name: 'Thẻ Beta' })).toBeTruthy()
    expect(edit().value).toBe(beta.description)
    view.unmount(); trigger.remove()
  })

  it('distinguishes missing description data from null/empty without modifying legacy card objects', () => {
    const cards = useBoardStore.getState().boards[0].lists[0].cards
    const before = structuredClone(cards)
    render(<LiveBoard />); open('Thẻ chưa tải')
    expect(screen.getByText('Chưa có dữ liệu mô tả cho thẻ này.')).toBeTruthy()
    expect(screen.queryByText('Chưa có mô tả.')).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Edit' })).toBeNull()
    close()
    for (const title of ['Thẻ null', 'Thẻ rỗng']) {
      open(title)
      expect(screen.getByText('Chưa có mô tả.')).toBeTruthy()
      expect(edit().value).toBe('')
      close()
    }
    expect(cards).toEqual(before)
    expect(Object.hasOwn(cards[2], 'description')).toBe(false)
  })

  it.each(['Admin', 'Member'])('allows %s to edit and preview', role => {
    setRole(role); render(<LiveBoard />); open()
    expect(edit('**Nháp**').value).toBe('**Nháp**')
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(within(screen.getByRole('dialog')).getByText('Nháp').tagName).toBe('STRONG')
  })

  it.each(['Observer', undefined, null, 'Guest', 'OWNER', 'member', 1])('keeps role %s read-only', role => {
    setRole(role); render(<LiveBoard />); open()
    expect(screen.getByRole('heading', { name: 'Mô tả gốc' })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hủy chỉnh sửa' })).toBeNull()
  })

  it.each(['edit', 'preview'])('discards the %s draft immediately on permission revocation and does not restore it after a regrant', mode => {
    render(<LiveBoard />); open(); edit('**Bí mật bản nháp**')
    if (mode === 'preview') fireEvent.click(screen.getByRole('tab', { name: 'Preview' }))
    else within(screen.getByRole('dialog')).getByRole('textbox').focus()
    setRole('Observer')
    expect(within(screen.getByRole('dialog')).queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Edit' })).toBeNull()
    expect(screen.queryByText('Bí mật bản nháp')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Mô tả gốc' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đóng chi tiết thẻ' }))
    setRole('Member')
    expect(edit().value).toBe(source)
  })

  it('makes no API calls, store notifications or cache writes through the entire draft lifecycle', () => {
    const apiSpy = vi.spyOn(api, 'apiRequest').mockRejectedValue(new Error('Unexpected API call'))
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'))
    const cacheSpy = vi.spyOn(Storage.prototype, 'setItem')
    const changed = vi.fn()
    const unsubscribe = useBoardStore.subscribe(changed)
    const before = useBoardStore.getState().boards
    try {
      render(<LiveBoard />); open(); edit(draft)
      fireEvent.click(screen.getByRole('tab', { name: 'Preview' }))
      fireEvent.click(screen.getByRole('button', { name: 'Hủy chỉnh sửa' }))
      edit('Nháp khi đóng'); close(); open('Thẻ chưa tải'); close()
      expect(apiSpy).not.toHaveBeenCalled()
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(cacheSpy).not.toHaveBeenCalled()
      expect(changed).not.toHaveBeenCalled()
      expect(useBoardStore.getState().boards).toBe(before)
    } finally { unsubscribe() }
  })

  it('does not reopen a stale selection after changing boards or removing the selected card', () => {
    render(<LiveBoard />); open(); edit(draft)
    const board = useBoardStore.getState().boards[0]
    act(() => useBoardStore.setState({ boards: [{ ...board, id: 'another-board' }] }))
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => useBoardStore.setState({ boards: [board] }))
    expect(screen.queryByRole('dialog')).toBeNull()
    open()
    act(() => useBoardStore.setState({ boards: [{ ...board, lists: [{ ...board.lists[0], cards: [] }] }] }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('retains existing drag suppression on the dedicated detail trigger', async () => {
    render(<LiveBoard />)
    const surface = await screen.findByRole('listitem', { name: 'Di chuyển thẻ Thẻ Alpha' })
    surface.focus()
    fireEvent.keyDown(surface, { key: ' ', code: 'Space' })
    await waitFor(() => expect(surface.getAttribute('data-dragging')).toBe('true'))
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(surface.getAttribute('data-dragging')).toBe('false'))
    fireEvent.click(screen.getByRole('button', { name: 'Mở chi tiết thẻ Thẻ Alpha' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    const trigger = screen.getByRole('button', { name: 'Mở chi tiết thẻ Thẻ Alpha' })
    fireEvent.keyDown(trigger, { key: 'Enter', code: 'Enter' })
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog')).toBeTruthy()
    const textarea = edit(draft)
    fireEvent.keyDown(textarea, { key: ' ', code: 'Space' })
    expect(surface.getAttribute('data-dragging')).toBe('false')
  })
})
