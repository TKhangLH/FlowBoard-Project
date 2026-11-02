// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BoardDragDrop, SortableKanbanCard } from './BoardDragDrop'
import { createMoveController } from './controller'
import { isCardDragOrigin } from './cardActivation'
import type { Board } from '../types/board.types'

afterEach(cleanup)

describe('whole Card activation (DOM only, browser gestures tested separately)', () => {
  it('accepts nested title/background while rejecting standard and custom interactive regions', () => {
    const card = document.createElement('li')
    card.innerHTML = '<span><strong>Title</strong></span><button><svg></svg></button><input /><textarea></textarea><select></select><a href="#">Link</a><div contenteditable="true"><span>Edit</span></div><div data-no-drag><i>Excluded</i></div><div data-drag-interactive><b>Action</b></div><div role="button"><em>Action</em></div>'
    expect(isCardDragOrigin(card, card)).toBe(true)
    expect(isCardDragOrigin(card.querySelector('strong'), card)).toBe(true)
    for (const selector of ['svg', 'input', 'textarea', 'select', 'a', '[contenteditable] span', 'i', 'b', 'em']) {
      expect(isCardDragOrigin(card.querySelector(selector), card)).toBe(false)
    }
    expect(isCardDragOrigin(document.createElement('span'), card)).toBe(false)
    expect(isCardDragOrigin(null, card)).toBe(false)
  })

  it('does not activate by mouse, touch or keyboard from controls; their normal actions still work', async () => {
    const board: Board = { id: 'controls', workspaceId: 'synthetic', name: 'Controls', role: 'Member', lists: [] }
    const controller = createMoveController({ read: () => board, update: vi.fn(), session: () => 'actor' })
    const action = vi.fn()
    render(<BoardDragDrop board={board} controller={controller}><ul><SortableKanbanCard card={{ id: 'a', title: 'Alpha' }}>
      <span>Title</span><button onClick={action}>Card action</button><input aria-label="Card input" />
      <textarea aria-label="Card textarea" /><a href="#synthetic">Card link</a>
      <div contentEditable suppressContentEditableWarning>Editable</div>
      <span data-no-drag>Custom action</span>
    </SortableKanbanCard></ul></BoardDragDrop>)
    const card = await screen.findByRole('listitem', { name: 'Di chuyển thẻ Alpha' })
    for (const control of [screen.getByRole('button'), screen.getByRole('textbox', { name: 'Card input' }),
      screen.getByRole('textbox', { name: 'Card textarea' }), screen.getByRole('link'), screen.getByText('Editable'), screen.getByText('Custom action')]) {
      fireEvent.mouseDown(control, { button: 0, clientX: 10, clientY: 10 })
      fireEvent.mouseMove(document, { clientX: 50, clientY: 50 })
      fireEvent.mouseUp(document)
      fireEvent.keyDown(control, { code: 'Space', key: ' ' })
      fireEvent.touchStart(control, { touches: [{ identifier: 1, clientX: 10, clientY: 10 }] })
      fireEvent.touchMove(document, { touches: [{ identifier: 1, clientX: 50, clientY: 50 }] })
      fireEvent.touchEnd(document, { touches: [] })
      expect(card.getAttribute('data-dragging')).toBe('false')
    }
    fireEvent.click(screen.getByRole('button'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Card input' }), { target: { value: 'Draft' } })
    expect(action).toHaveBeenCalledOnce()
    expect((screen.getByRole('textbox', { name: 'Card input' }) as HTMLInputElement).value).toBe('Draft')
    await waitFor(() => expect(controller.getState('controls').phase).toBe('ready'))
  })
})
