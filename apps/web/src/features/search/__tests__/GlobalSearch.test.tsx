// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GlobalSearch } from '../GlobalSearch'
import { searchApi } from '../searchApi'
import { searchConfig } from '../searchConfig'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { boardHit, cardHit, deferred, result, uuid } from './fixtures'
import type { SearchResult } from '../searchSchema'

vi.mock('../searchApi', () => ({ searchApi: vi.fn() }))
const adapter = vi.mocked(searchApi)
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(300) }) }
const type = (value = 'thiet ke') => {
  const input = screen.getByRole('combobox')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  return input
}
beforeEach(() => {
  vi.useFakeTimers()
  adapter.mockReset().mockResolvedValue(result())
  searchConfig.enabled = true
  useAuthStore.setState({ isAuthenticated: true, user: { id: uuid(10), name: 'Synthetic', email: 'synthetic@example.test' }, token: 'synthetic' })
  window.history.replaceState(null, '', '/?data=mock')
})
afterEach(() => { cleanup(); vi.useRealTimers(); searchConfig.enabled = true; vi.restoreAllMocks() })

describe('header search accessibility and interaction', () => {
  it('shows hints, loading, grouped results, context and safe snippet text', async () => {
    const pending = deferred<SearchResult>()
    adapter.mockReturnValue(pending.promise)
    render(<GlobalSearch />)
    const input = type(' ')
    expect(screen.getByText('Nhập ít nhất 2 ký tự để tìm kiếm.')).toBeTruthy()
    fireEvent.change(input, { target: { value: 'thiet ke' } }); await tick()
    expect(screen.getByText('Đang tìm…')).toBeTruthy()
    await act(async () => pending.resolve(result()))
    expect(within(screen.getByRole('group', { name: 'Board' })).getByRole('option').textContent).toBe(boardHit.type === 'board' ? boardHit.name : '')
    expect(within(screen.getByRole('group', { name: 'Thẻ' })).getByText('Thiết kế Board / Cần làm')).toBeTruthy()
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('2 kết quả')
    expect(input.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id)
  })
  it('shows empty, error and retry with the same query', async () => {
    adapter.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(result([]))
    render(<GlobalSearch />)
    type(); await tick()
    expect(screen.getByText('Không thể tìm kiếm. Vui lòng thử lại.')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Thử lại' })))
    expect(screen.getByText('Không tìm thấy kết quả.')).toBeTruthy()
    expect(adapter.mock.calls.map(call => call[0].q)).toEqual(['thiet ke', 'thiet ke'])
  })
  it('loads the next combined page and removes duplicate items', async () => {
    adapter.mockResolvedValueOnce(result([boardHit], 1, 21)).mockResolvedValueOnce(result([boardHit, cardHit], 2, 21))
    render(<GlobalSearch />)
    type(); await tick()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' })))
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Tải thêm' })).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('21 kết quả')
  })
  it.each(['/', 'Control+k', 'Meta+k'])('opens with %s and cleans up listeners on unmount', key => {
    const add = vi.spyOn(document, 'addEventListener'), remove = vi.spyOn(document, 'removeEventListener')
    const view = render(<GlobalSearch />)
    fireEvent.keyDown(document.body, { key: key.at(-1), ctrlKey: key.startsWith('Control'), metaKey: key.startsWith('Meta') })
    expect(document.activeElement).toBe(screen.getByRole('combobox'))
    expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('true')
    const listener = add.mock.calls.find(call => call[0] === 'keydown')![1]
    view.unmount()
    expect(remove).toHaveBeenCalledWith('keydown', listener)
  })
  it('does not intercept typing, IME or shortcuts while a modal is active', () => {
    render(<><GlobalSearch /><input aria-label="Other input" /><textarea aria-label="Other textarea" /><div contentEditable data-testid="editable" /></>)
    for (const target of [screen.getByLabelText('Other input'), screen.getByLabelText('Other textarea'), screen.getByTestId('editable')]) {
      target.focus()
      expect(fireEvent.keyDown(target, { key: '/' })).toBe(true)
      expect(document.activeElement).toBe(target)
    }
    fireEvent.compositionStart(document.body)
    expect(fireEvent.keyDown(document.body, { key: '/', isComposing: true })).toBe(true)
    fireEvent.compositionEnd(document.body)
    const modal = document.createElement('dialog'); modal.setAttribute('open', '')
    document.body.append(modal)
    expect(fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })).toBe(true)
    modal.remove()
    expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('false')
  })
  it.each(['Control', 'Meta'])('opens with %s+K from another editable field', modifier => {
    render(<><GlobalSearch /><input aria-label="Other input" /><textarea aria-label="Other textarea" /><div contentEditable tabIndex={0} data-testid="editable" /></>)
    for (const target of [screen.getByLabelText('Other input'), screen.getByLabelText('Other textarea'), screen.getByTestId('editable')]) {
      target.focus()
      expect(fireEvent.keyDown(target, { key: 'k', ctrlKey: modifier === 'Control', metaKey: modifier === 'Meta' })).toBe(false)
      expect(document.activeElement).toBe(screen.getByRole('combobox'))
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
    }
  })
  it.each(['Control', 'Meta'])('preserves editable focus for %s+K during IME or an active modal', modifier => {
    render(<><GlobalSearch /><input aria-label="Other input" /></>)
    const target = screen.getByLabelText('Other input')
    target.focus()
    const shortcut = { key: 'k', ctrlKey: modifier === 'Control', metaKey: modifier === 'Meta' }
    fireEvent.compositionStart(target)
    expect(fireEvent.keyDown(target, shortcut)).toBe(true)
    fireEvent.compositionEnd(target)
    expect(fireEvent.keyDown(target, { ...shortcut, isComposing: true })).toBe(true)
    expect(fireEvent.keyDown(target, { ...shortcut, keyCode: 229 })).toBe(true)
    for (const attributes of [{ 'aria-modal': 'true' }, { open: '' }]) {
      const modal = document.createElement('dialog')
      Object.entries(attributes).forEach(([key, value]) => modal.setAttribute(key, value))
      document.body.append(modal)
      expect(fireEvent.keyDown(target, shortcut)).toBe(true)
      modal.remove()
    }
    expect(document.activeElement).toBe(target)
    expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('false')
  })
  it('waits for compositionend and does not handle Enter/Arrow/Escape during composition', async () => {
    render(<GlobalSearch />)
    const input = screen.getByRole('combobox')
    fireEvent.focus(input); fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: 'thiết kế' } })
    await tick()
    expect(adapter).not.toHaveBeenCalled()
    for (const key of ['Enter', 'ArrowDown', 'Escape']) expect(fireEvent.keyDown(input, { key, isComposing: true })).toBe(true)
    expect(input.getAttribute('aria-expanded')).toBe('true')
    fireEvent.compositionEnd(input); await tick()
    expect(adapter).toHaveBeenCalledOnce()
  })
  it.each(['board', 'card'] as const)('selects a %s with arrows/Enter and preserves mock mode', async kind => {
    render(<GlobalSearch />)
    const input = type(); await tick()
    fireEvent.keyDown(input, { key: kind === 'board' ? 'ArrowDown' : 'ArrowUp' })
    const selected = screen.getAllByRole('option').find(item => item.getAttribute('aria-selected') === 'true')!
    expect(input.getAttribute('aria-activedescendant')).toBe(selected.id)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(window.location.pathname).toBe(`/boards/${uuid(1)}`)
    expect(new URLSearchParams(window.location.search).get('cardId')).toBe(kind === 'card' ? uuid(2) : null)
    expect(new URLSearchParams(window.location.search).get('data')).toBe('mock')
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  it('supports mouse selection, Escape and outside click without swallowing text input', async () => {
    render(<GlobalSearch />)
    const input = type(); await tick()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.focus(input); await tick()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.focus(input); await tick()
    fireEvent.click(screen.getAllByRole('option')[1])
    expect(new URLSearchParams(window.location.search).get('cardId')).toBe(uuid(2))
  })
  it('reopens on continued typing when selection keeps the same mounted Header/input', async () => {
    render(<GlobalSearch />)
    const input = type(); await tick()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.getAttribute('aria-expanded')).toBe('false')
    fireEvent.change(input, { target: { value: 'second query' } })
    await tick()
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })
  it('restarts a cancelled search when focus leaves and returns in the same React batch', async () => {
    render(<><GlobalSearch /><button>Other control</button></>)
    const input = type(); await tick()
    expect(screen.getAllByRole('option')).toHaveLength(2)
    act(() => {
      fireEvent.blur(input, { relatedTarget: screen.getByRole('button', { name: 'Other control' }) })
      fireEvent.focus(input)
    })
    await tick()
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(adapter).toHaveBeenCalledTimes(2)
  })
  it('keeps loaded pages when focus moves between controls inside search', async () => {
    adapter.mockResolvedValueOnce(result([boardHit], 1, 21)).mockResolvedValueOnce(result([cardHit], 2, 21))
    render(<GlobalSearch />)
    const input = type(); await tick()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' })))
    const control = screen.getByRole('button', { name: 'Đóng tìm kiếm' })
    fireEvent.blur(input, { relatedTarget: control })
    fireEvent.focus(input)
    await tick()
    expect(adapter).toHaveBeenCalledTimes(2)
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })
  it('closes with Escape from retry controls as well as the input', async () => {
    adapter.mockRejectedValueOnce(new Error('synthetic failure'))
    render(<GlobalSearch />)
    type(); await tick()
    const retry = screen.getByRole('button', { name: 'Thử lại' })
    retry.focus()
    fireEvent.keyDown(retry, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  it('aborts and clears query/results on account change and logout; does not persist results', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    render(<GlobalSearch />)
    type(); await tick()
    const signal = adapter.mock.calls[0][1]
    storage.mockClear()
    act(() => useAuthStore.setState({ user: { id: uuid(11), name: 'Other', email: 'other@example.test' }, token: 'other-synthetic' }))
    expect(signal.aborted).toBe(true)
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('')
    expect(screen.queryByRole('option')).toBeNull()
    expect(storage.mock.calls.some(call => String(call[1]).includes('Thiết kế giao diện'))).toBe(false)
    act(() => useAuthStore.setState({ isAuthenticated: false, user: null, token: null }))
    expect(screen.queryByRole('combobox')).toBeNull()
  })
  it('keeps an in-flight search when profile metadata changes for the same account', async () => {
    const pending = deferred<SearchResult>()
    adapter.mockReturnValueOnce(pending.promise)
    render(<GlobalSearch />)
    const input = type(); await tick()
    const signal = adapter.mock.calls[0][1]
    act(() => useAuthStore.setState(state => ({ user: { ...state.user!, name: 'Updated synthetic profile', avatarUrl: 'synthetic.png' } })))
    expect(signal.aborted).toBe(false)
    expect((input as HTMLInputElement).value).toBe('thiet ke')
    await act(async () => pending.resolve(result()))
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })
  it('renders nothing, registers no hotkey and makes no request when disabled', async () => {
    searchConfig.enabled = false
    const add = vi.spyOn(document, 'addEventListener')
    render(<GlobalSearch />)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(add.mock.calls.filter(call => call[0] === 'keydown')).toHaveLength(0)
    fireEvent.keyDown(document.body, { key: '/' }); await tick()
    expect(adapter).not.toHaveBeenCalled()
  })
})
