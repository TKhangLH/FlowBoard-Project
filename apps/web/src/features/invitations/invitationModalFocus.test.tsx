// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi, type Invitation } from './invitationApi'
import { InviteMembersModal } from './InviteMembersModal'

const actor = '11111111-1111-4111-8111-111111111111'
const target = '22222222-2222-4222-8222-222222222222'
const scope = { type: 'board', id: '33333333-3333-4333-8333-333333333333' } as const
const pending: Invitation = { id: target, kind: 'link', boardId: scope.id, workspaceId: null,
  email: null, role: 'Member', status: 'pending', createdAt: '2026-11-19T00:00:00.000Z', expiresAt: '2030-01-01T00:00:00.000Z' }

beforeEach(() => {
  useAuthStore.setState({ user: { id: actor, name: 'Synthetic Admin', email: 'admin@example.invalid' },
    token: 'synthetic-focus-test', isAuthenticated: true })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true,
    value: function(this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true,
    value: function(this: HTMLDialogElement) { this.open = false } })
  vi.spyOn(invitationApi, 'members').mockResolvedValue([
    { id: actor, fullName: 'Synthetic Admin', email: 'admin@example.invalid', role: 'Admin' },
    { id: target, fullName: 'Synthetic Member', email: 'member@example.invalid', role: 'Member' },
  ])
  vi.spyOn(invitationApi, 'list').mockResolvedValue([pending])
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('invitation destructive confirmation keyboard access', () => {
  it.each([
    ['Xóa khỏi Board', 'removeMember'],
    ['Thu hồi lời mời', 'revoke'],
  ] as const)('focuses safe cancellation and returns to %s without submitting', async (label, method) => {
    const mutation = vi.spyOn(invitationApi, method)
    render(<InviteMembersModal scope={scope} name="Synthetic Board" onClose={() => {}} />)
    const origin = await screen.findByRole('button', { name: label })
    await waitFor(() => expect(origin.hasAttribute('disabled')).toBe(false))
    fireEvent.click(origin)
    const confirmation = screen.getByRole('group', { name: 'Xác nhận thao tác' })
    const cancel = within(confirmation).getByRole('button', { name: 'Hủy' })
    expect(document.activeElement).toBe(cancel)
    expect(mutation).not.toHaveBeenCalled()
    fireEvent.click(cancel)
    expect(screen.queryByRole('group', { name: 'Xác nhận thao tác' })).toBeNull()
    expect(document.activeElement).toBe(origin)
    expect(mutation).not.toHaveBeenCalled()
  })
})
