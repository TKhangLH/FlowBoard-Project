// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RescheduleConfirmModal } from './RescheduleConfirmModal'

describe('RescheduleConfirmModal', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      },
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      },
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('hiển thị thông tin cảnh báo ngày quá khứ và tên thẻ', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <RescheduleConfirmModal
        cardTitle="Thẻ kiểm thử"
        targetDateIso="2026-11-01T09:00:00.000Z"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    expect(screen.getAllByText(/Xác nhận thay đổi hạn chót/)[0]).toBeDefined()
    expect(screen.getByText(/Thẻ kiểm thử/)).toBeDefined()
    expect(screen.getByRole('alert').textContent).toContain('quá khứ')
  })

  it('gọi onCancel khi người dùng nhấn "Hủy thao tác"', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <RescheduleConfirmModal
        cardTitle="Thẻ kiểm thử"
        targetDateIso="2026-11-01T09:00:00.000Z"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    const cancelButton = screen.getByRole('button', { name: 'Hủy thao tác' })
    fireEvent.click(cancelButton)

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('gọi onConfirm khi người dùng nhấn "Xác nhận đổi ngày"', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <RescheduleConfirmModal
        cardTitle="Thẻ kiểm thử"
        targetDateIso="2026-11-01T09:00:00.000Z"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    const confirmButton = screen.getByRole('button', { name: 'Xác nhận đổi ngày' })
    fireEvent.click(confirmButton)

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
  })
})
