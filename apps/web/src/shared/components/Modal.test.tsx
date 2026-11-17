// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Modal } from './Modal'

const savedShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const savedClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')

function ModalHarness({ card = false }: { card?: boolean }) {
  const [open, setOpen] = useState(true)
  return open ? <Modal title="Cửa sổ thử nghiệm" onClose={() => setOpen(false)}
    className={card ? 'flow-modal--card' : undefined} hideHeader={card}>
    <button type="button">Nội dung</button>
  </Modal> : null
}

beforeEach(() => {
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
  if (savedShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', savedShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (savedClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', savedClose)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

function focusOpener() {
  const opener = document.createElement('button')
  opener.textContent = 'Mở thẻ'
  document.body.appendChild(opener)
  opener.focus()
  return opener
}

describe('Modal', () => {
  it('closes on Escape and returns focus to the opener', () => {
    const opener = focusOpener()
    render(<ModalHarness />)
    const dialog = screen.getByRole('dialog', { name: 'Cửa sổ thử nghiệm' })

    fireEvent(dialog, new Event('cancel', { cancelable: true }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('closes with the X button and returns focus to the opener', () => {
    const opener = focusOpener()
    render(<ModalHarness />)

    fireEvent.click(screen.getByRole('button', { name: 'Đóng cửa sổ' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('closes when the card overlay is clicked outside the panel', () => {
    render(<ModalHarness card />)
    fireEvent.click(screen.getByRole('dialog', { name: 'Cửa sổ thử nghiệm' }))

    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
