// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InviteMembersButton } from './InviteMembersModal'
import { invitationApi } from './invitationApi'
import { useAuthStore } from '../auth/stores/useAuthStore'

const user = { id: 'synthetic', name: 'Synthetic', email: 'synthetic@example.test' }
const scope = { type: 'board' as const, id: 'board' }
beforeEach(() => {
  useAuthStore.setState({ user, token: 'synthetic', isAuthenticated: true })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function(this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function(this: HTMLDialogElement) { this.open = false } })
  vi.spyOn(invitationApi, 'members').mockResolvedValue([{ ...user, fullName: user.name, role: 'Admin' }])
  vi.spyOn(invitationApi, 'list').mockResolvedValue([])
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('closes an already open invite form when the Board role is downgraded', async () => {
  const view = render(<InviteMembersButton scope={scope} name="Synthetic" role="Admin" />)
  fireEvent.click(screen.getByRole('button', { name: 'Mời thành viên' }))
  await screen.findByLabelText('Email (tối đa 50)')
  vi.mocked(invitationApi.members).mockResolvedValue([{ ...user, fullName: user.name, role: 'Observer' }])
  view.rerender(<InviteMembersButton scope={scope} name="Synthetic" role="Observer" />)
  expect(screen.queryByLabelText('Email (tối đa 50)')).toBeNull()
  expect(screen.getByRole('button', { name: 'Thành viên' })).toBeTruthy()
  view.rerender(<InviteMembersButton scope={scope} name="Synthetic" role="Admin" />)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('does not display a pending invite result after a same-account session switch', async () => {
  let finish!: (value: never[]) => void
  vi.spyOn(invitationApi, 'email').mockImplementation(() => new Promise(resolve => { finish = resolve }))
  render(<InviteMembersButton scope={scope} name="Synthetic" role="Admin" />)
  fireEvent.click(screen.getByRole('button', { name: 'Mời thành viên' }))
  const input = await screen.findByLabelText('Email (tối đa 50)')
  await waitFor(() => expect((input as HTMLTextAreaElement).disabled).toBe(false))
  fireEvent.change(input, { target: { value: 'fixture@example.test' } })
  fireEvent.submit(input.closest('form')!)
  await act(async () => useAuthStore.setState({ token: 'synthetic-new-session' }))
  await act(async () => finish([]))
  expect(screen.queryByText(/đưa email vào hàng đợi/)).toBeNull()
  expect(screen.queryByLabelText('Email (tối đa 50)')).toBeNull()
})
