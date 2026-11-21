// @vitest-environment jsdom
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MentionInput } from './MentionInput'
import { emptyMentionDraft } from './mention'
import { commentApi } from './commentApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'

function Harness({ cardId = 'card', disabled = false }) {
  const [draft, setDraft] = useState(emptyMentionDraft)
  return <form onSubmit={event => { event.preventDefault(); throw new Error('Unexpected submit') }}>
    <MentionInput cardId={cardId} disabled={disabled} rows={2} label="Draft" draft={draft} onChange={setDraft} />
    <div data-testid="metadata">{JSON.stringify(draft.mentions)}</div>
  </form>
}
const members = [{ id: 'id-one', fullName: 'Trần Thị B' }, { id: 'id-two', fullName: 'Trần Thị B' }]
beforeEach(() => {
  vi.useFakeTimers()
  useAuthStore.setState({ user: { id: 'u', name: 'A', email: 'a@example.invalid' }, token: 'synthetic', isAuthenticated: true })
  vi.spyOn(commentApi, 'getMentionSuggestions').mockResolvedValue(members)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })
function type(value: string) {
  const input = screen.getByLabelText('Draft')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value, selectionStart: value.length } })
  return input
}
async function debounce() { await act(async () => { await vi.advanceTimersByTimeAsync(250) }) }

describe('mention combobox', () => {
  it('debounces empty/name query, picks duplicate names by keyboard, prevents Enter submit, and highlights', async () => {
    render(<Harness />)
    const input = type('@')
    expect(screen.getByRole('status').textContent).toContain('Đang tải')
    expect(commentApi.getMentionSuggestions).not.toHaveBeenCalled()
    await debounce()
    expect(commentApi.getMentionSuggestions).toHaveBeenLastCalledWith('card', '', expect.any(AbortSignal))
    type('@Trần')
    await debounce()
    expect(commentApi.getMentionSuggestions).toHaveBeenLastCalledWith('card', 'Trần', expect.any(AbortSignal))
    expect(screen.getAllByRole('option')).toHaveLength(2)
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input.getAttribute('aria-activedescendant')).toContain('-1')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((input as HTMLTextAreaElement).value).toBe('@Trần Thị B ')
    expect(screen.getByTestId('metadata').textContent).toContain('id-two')
    expect(document.querySelector('[data-mention-active="true"]')?.textContent).toBe('@Trần Thị B')
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  it('supports mouse selection and Escape', async () => {
    render(<Harness />)
    const input = type('@')
    await debounce()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    type('@T')
    await debounce()
    fireEvent.mouseDown(screen.getAllByRole('option')[0])
    fireEvent.click(screen.getAllByRole('option')[0])
    expect(screen.getByTestId('metadata').textContent).toContain('id-one')
  })
  it('scrolls the active option into the dropdown viewport when using arrows', async () => {
    render(<Harness />)
    const input = type('@')
    await debounce()
    const options = screen.getAllByRole('option')
    const viewport = screen.getByRole('listbox').parentElement!
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 } as DOMRect)
    vi.spyOn(options[1], 'getBoundingClientRect').mockReturnValue({ top: 110, bottom: 130 } as DOMRect)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(options[1].getAttribute('aria-selected')).toBe('true')
    expect(viewport.scrollTop).toBe(30)
  })
  it('opens above the input when a clipping ancestor leaves too little space below', async () => {
    render(<div data-testid="clip" style={{ overflowY: 'hidden' }}><Harness /></div>)
    const clip = screen.getByTestId('clip')
    vi.spyOn(clip, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 300 } as DOMRect)
    Object.defineProperty(clip, 'clientHeight', { configurable: true, value: 300 })
    const input = screen.getByLabelText('Draft')
    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue({ top: 220, bottom: 260 } as DOMRect)
    type('@')
    await debounce()
    const viewport = screen.getByRole('listbox').parentElement!
    expect(viewport.style.bottom).toBe('100%')
    expect(viewport.style.maxHeight).toBe('192px')
  })
  it('removes metadata on native word deletion within a repeated token', async () => {
    vi.mocked(commentApi.getMentionSuggestions).mockResolvedValue([{ id: 'aaa', fullName: 'aaa' }])
    render(<Harness />)
    const input = type('@') as HTMLTextAreaElement
    await debounce()
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: '@aaaaaa' } })
    input.setSelectionRange(3, 3)
    fireEvent(input, new InputEvent('beforeinput', { bubbles: true, inputType: 'deleteWordBackward' }))
    fireEvent.change(input, { target: { value: '@aaaa' } })
    expect(screen.getByTestId('metadata').textContent).toBe('[]')
    expect(document.querySelector('[data-mention-active]')).toBeNull()
  })
  it('does not select while IME composition is active', async () => {
    render(<Harness />)
    const input = type('@')
    await debounce()
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect((input as HTMLTextAreaElement).value).toBe('@')
    expect(screen.getByTestId('metadata').textContent).toBe('[]')
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.compositionEnd(input)
    await debounce()
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })
  it('shows empty and error states', async () => {
    vi.mocked(commentApi.getMentionSuggestions).mockResolvedValueOnce([]).mockRejectedValueOnce(new TypeError('network'))
    render(<Harness />)
    type('@Nobody')
    await debounce()
    expect(screen.getByRole('status').textContent).toBe('Không tìm thấy thành viên')
    type('@Other')
    await debounce()
    expect(screen.getByRole('status').textContent).toContain('Không thể kết nối')
  })
  it.each(['query', 'card', 'permission', 'session'])('ignores stale responses after %s changes', async change => {
    let resolve!: (value: typeof members) => void
    vi.mocked(commentApi.getMentionSuggestions).mockReturnValueOnce(new Promise(r => { resolve = r }))
    const view = render(<Harness />)
    type('@')
    await debounce()
    const signal = vi.mocked(commentApi.getMentionSuggestions).mock.calls[0][2]!
    if (change === 'query') type('@New')
    if (change === 'card') view.rerender(<Harness cardId="next" />)
    if (change === 'permission') view.rerender(<Harness disabled />)
    if (change === 'session') act(() => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }))
    await act(async () => resolve([{ id: 'stale', fullName: 'Stale response' }]))
    expect(signal.aborted).toBe(true)
    expect(screen.queryByText('Stale response')).toBeNull()
  })
  it('does not request suggestions for email or disabled input', async () => {
    const view = render(<Harness />)
    type('a@example.invalid')
    await debounce()
    view.rerender(<Harness disabled />)
    type('@')
    await debounce()
    expect(commentApi.getMentionSuggestions).not.toHaveBeenCalled()
  })
})
