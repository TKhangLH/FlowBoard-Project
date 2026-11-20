// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi, type Invitation } from './invitationApi'
import { InviteMembersModal } from './InviteMembersModal'
import { InvitationPage } from './InvitationPage'
import { captureInvitation, clearInvitation } from './invitationNavigation'

const id = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const scope = { type: 'board', id } as const
const token = 'a'.repeat(43)
const preview = { scopeType: 'board', name: 'Synthetic Board', role: 'Observer', expiresAt: '2030-01-01T00:00:00.000Z', requiresAuth: true } as const
const invite: Invitation = { id: other, kind: 'email', boardId: id, workspaceId: null, email: 'guest@example.invalid', role: 'Member', status: 'pending', expiresAt: preview.expiresAt, createdAt: preview.expiresAt }
const member = { id, fullName: 'Synthetic Admin', email: 'admin@example.invalid', role: 'Admin' }
beforeEach(() => {
  sessionStorage.clear(); window.history.replaceState(null, '', '/')
  useAuthStore.setState({ user: { id, name: 'Synthetic', email: member.email }, token: 'synthetic', isAuthenticated: true })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function(this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function(this: HTMLDialogElement) { this.open = false } })
  vi.spyOn(invitationApi, 'members').mockResolvedValue([member])
  vi.spyOn(invitationApi, 'workspaceMembers').mockResolvedValue({ members: [member], guests: [] })
  vi.spyOn(invitationApi, 'list').mockResolvedValue([])
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const modal = () => render(<StrictMode><InviteMembersModal scope={scope} name="Synthetic" onClose={() => {}} /></StrictMode>)
describe('PBI-045 UI behavior — simulated API', () => {
  it('submits an atomic normalized batch and reloads pending; suppresses duplicate submit', async () => {
    let resolve!: (rows: Invitation[]) => void
    const send = vi.spyOn(invitationApi, 'email').mockImplementation(() => new Promise(done => { resolve = done }))
    modal()
    const input = await screen.findByLabelText('Email (tối đa 50)')
    await waitFor(() => expect((screen.getByRole('button', { name: 'Gửi lời mời' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.change(input, { target: { value: ' GUEST@example.invalid;guest@example.invalid\nsecond@example.invalid' } })
    fireEvent.submit(input.closest('form')!); fireEvent.submit(input.closest('form')!)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(scope, ['guest@example.invalid', 'second@example.invalid'], 'Member')
    vi.mocked(invitationApi.list).mockResolvedValue([invite])
    await act(async () => resolve([invite]))
    expect(await screen.findByText(invite.email!)).toBeTruthy()
    expect(screen.getByText(/đưa email vào hàng đợi/)).toBeTruthy()
  })
  it('keeps all emails on a conflict and displays the offending address', async () => {
    vi.spyOn(invitationApi, 'email').mockRejectedValue(new ApiError('Email này đã là thành viên của Board', 409, 'CONFLICT', { email: 'guest@example.invalid' }))
    modal(); const input = await screen.findByLabelText('Email (tối đa 50)')
    await waitFor(() => expect((input as HTMLTextAreaElement).disabled).toBe(false))
    fireEvent.change(input, { target: { value: 'guest@example.invalid;other@example.invalid' } }); fireEvent.submit(input.closest('form')!)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Email này đã là thành viên của Board (guest@example.invalid)')
    expect((input as HTMLTextAreaElement).value).toBe('guest@example.invalid;other@example.invalid')
  })
  it('copies the one-time URL, retains manual copy on clipboard failure, and confirms revoke', async () => {
    const url = `https://example.invalid/invitations/accept?token=${token}`
    vi.spyOn(invitationApi, 'link').mockResolvedValue({ ...invite, kind: 'link', email: null, inviteUrl: url })
    vi.spyOn(invitationApi, 'revoke').mockResolvedValue({ ...invite, status: 'revoked' })
    const writeText = vi.fn().mockRejectedValue(new Error('Denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    modal(); await screen.findByLabelText('Email (tối đa 50)')
    await waitFor(() => expect((screen.getByText('Tạo link mời') as HTMLButtonElement).disabled).toBe(false))
    vi.mocked(invitationApi.list).mockResolvedValue([{ ...invite, kind: 'link', email: null }])
    fireEvent.click(screen.getByText('Tạo link mời'))
    const field = await screen.findByLabelText('Link mời')
    await waitFor(() => expect((screen.getByText('Copy link') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByText('Copy link'))
    expect(await screen.findByText(/Không thể sao chép tự động/)).toBeTruthy()
    expect((field as HTMLInputElement).value).toBe(url); expect(writeText).toHaveBeenCalledWith(url)
    writeText.mockResolvedValue(undefined); fireEvent.click(screen.getByText('Copy link'))
    expect(await screen.findByText('Đã sao chép link mời.')).toBeTruthy()
    fireEvent.click(screen.getByText('Thu hồi lời mời'))
    expect(invitationApi.revoke).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Xác nhận'))
    await waitFor(() => expect(invitationApi.revoke).toHaveBeenCalledWith(scope, other))
    await waitFor(() => expect(screen.queryByLabelText('Link mời')).toBeNull())
  })
  it.each(['Member', 'Observer'])('does not request pending or expose controls to Board %s', async role => {
    vi.mocked(invitationApi.members).mockResolvedValue([{ ...member, role }])
    modal(); await screen.findByText(member.email)
    expect(screen.queryByText('Gửi lời mời')).toBeNull()
    expect(screen.queryByText('Xóa khỏi Board')).toBeNull()
    expect(invitationApi.list).not.toHaveBeenCalled()
  })
  it('Workspace ADMIN may invite MEMBER but cannot manage members', async () => {
    vi.mocked(invitationApi.workspaceMembers).mockResolvedValue({ members: [{ ...member, role: 'ADMIN' }, { ...member, id: other, role: 'MEMBER' }], guests: [] })
    render(<InviteMembersModal scope={{ type: 'workspace', id }} name="Synthetic" onClose={() => {}} />)
    const roles = await screen.findByLabelText('Vai trò lời mời')
    expect(within(roles).getAllByRole('option').map(option => option.textContent)).toEqual(['Member'])
    expect(screen.queryByText('Lưu vai trò')).toBeNull(); expect(screen.queryByText('Xóa khỏi Workspace')).toBeNull()
  })
  it('turns off admin controls after a 403', async () => {
    vi.spyOn(invitationApi, 'link').mockRejectedValue(new ApiError('Forbidden', 403))
    modal(); await screen.findByLabelText('Email (tối đa 50)')
    await waitFor(() => expect((screen.getByText('Tạo link mời') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByText('Tạo link mời'))
    await screen.findByRole('alert'); expect(screen.queryByText('Gửi lời mời')).toBeNull()
  })
})

describe('PBI-045 invitation navigation/auth', () => {
  it.each([`/invite/${token}`, `/invitations/accept?token=${token}`])('captures %s, strips URL and restores only in the same tab', path => {
    window.history.replaceState(null, '', path)
    expect(captureInvitation()).toEqual({ token, invalid: false })
    expect(window.location.href).not.toContain(token)
    expect(localStorage.getItem('flowboard-pending-invitation')).toBeNull()
    expect(captureInvitation()).toEqual({ token, invalid: false })
    clearInvitation(); expect(captureInvitation()).toBeNull()
  })
  it('discards an expired pending auth continuation', () => {
    sessionStorage.setItem('flowboard-pending-invitation', JSON.stringify({ token, savedAt: Date.now() - 31 * 60_000 }))
    expect(captureInvitation()).toBeNull()
  })
  it('previews anonymously, waits for auth, then accepts once under StrictMode', async () => {
    useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
    vi.spyOn(invitationApi, 'preview').mockResolvedValue(preview)
    const accept = vi.spyOn(invitationApi, 'accept').mockResolvedValue({ scopeType: 'board', scopeId: id, name: 'Synthetic Board', role: 'Observer' })
    const accepted = vi.fn()
    render(<StrictMode><InvitationPage token={token} invalid={false} onAccepted={accepted} onCancel={() => {}} /></StrictMode>)
    await screen.findByRole('heading', { name: 'Đăng nhập' }); expect(accept).not.toHaveBeenCalled()
    act(() => useAuthStore.setState({ user: { id, name: 'Synthetic', email: member.email }, token: 'synthetic', isAuthenticated: true }))
    await waitFor(() => expect(accepted).toHaveBeenCalledWith({ scopeType: 'board', scopeId: id, name: 'Synthetic Board', role: 'Observer' }))
    expect(accept).toHaveBeenCalledTimes(1)
  })
  it('keeps a wrong-account invite retryable; invalid/revoked invites cannot accept', async () => {
    vi.spyOn(invitationApi, 'preview').mockResolvedValue(preview)
    vi.spyOn(invitationApi, 'accept').mockRejectedValue(new ApiError('Forbidden', 403))
    render(<InvitationPage token={token} invalid={false} onAccepted={vi.fn()} onCancel={() => {}} />)
    await screen.findByText('Forbidden'); expect(screen.getByText('Dùng tài khoản khác')).toBeTruthy()
    cleanup()
    vi.mocked(invitationApi.preview).mockRejectedValue(new ApiError('Liên kết mời không hợp lệ hoặc đã hết hạn.', 410))
    vi.mocked(invitationApi.accept).mockClear()
    render(<InvitationPage token={token} invalid={false} onAccepted={vi.fn()} onCancel={() => {}} />)
    await screen.findByText('Liên kết mời không hợp lệ hoặc đã hết hạn.')
    expect(invitationApi.accept).not.toHaveBeenCalled(); expect(screen.queryByText('Thử lại')).toBeNull()
  })
  it('automatically retries acceptance after a different account signs in', async () => {
    vi.spyOn(invitationApi, 'preview').mockResolvedValue(preview)
    const accept = vi.spyOn(invitationApi, 'accept')
      .mockRejectedValueOnce(new ApiError('Wrong account', 403))
      .mockResolvedValueOnce({ scopeType: 'board', scopeId: id, name: 'Synthetic Board', role: 'Observer' })
    const accepted = vi.fn()
    render(<InvitationPage token={token} invalid={false} onAccepted={accepted} onCancel={() => {}} />)
    await screen.findByText('Wrong account')
    act(() => useAuthStore.setState({ user: { id: other, name: 'Synthetic Guest', email: 'guest@example.invalid' }, token: 'synthetic-guest' }))
    await waitFor(() => expect(accepted).toHaveBeenCalledWith({ scopeType: 'board', scopeId: id, name: 'Synthetic Board', role: 'Observer' }))
    expect(accept).toHaveBeenCalledTimes(2)
  })
})
