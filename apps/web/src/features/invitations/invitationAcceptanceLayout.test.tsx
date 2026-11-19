// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api'
import { LoginPage } from '../auth/components/LoginPage'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi } from './invitationApi'
import { InvitationPage } from './InvitationPage'

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false,
    isLoading: false, errorMessage: null, errorCode: null })
  vi.spyOn(invitationApi, 'preview').mockResolvedValue({ scopeType: 'workspace',
    name: 'Workspace minh họa', role: 'MEMBER', expiresAt: '2030-01-01T00:00:00.000Z', requiresAuth: true })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('invitation acceptance layout', () => {
  it('keeps invitation details and both auth modes inside a single page shell', async () => {
    const { container } = render(<InvitationPage token={'a'.repeat(43)} invalid={false} onAccepted={vi.fn()} onCancel={vi.fn()} />)
    await screen.findByRole('heading', { name: 'Đăng nhập', level: 2 })
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(screen.getAllByText('FlowBoard', { exact: true })).toHaveLength(1)
    expect(screen.getByText('Workspace minh họa')).toBeTruthy()
    expect(container.querySelectorAll('.invitation-accept-shell > .invitation-auth')).toHaveLength(1)
    expect(container.querySelectorAll('.invitation-auth main')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))
    expect(screen.getByRole('heading', { name: 'Đăng ký tài khoản', level: 2 })).toBeTruthy()
    expect(screen.getByLabelText('Tên đầy đủ')).toBeTruthy()
    expect(screen.getByText('Workspace minh họa')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
    expect(screen.getByRole('heading', { name: 'Đăng nhập', level: 2 })).toBeTruthy()
  })

  it('keeps the standalone login page layout when embedding is not requested', () => {
    render(<LoginPage />)
    expect(screen.getByRole('heading', { name: 'Đăng nhập', level: 1 })).toBeTruthy()
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(document.querySelector('.invitation-auth')).toBeNull()
  })

  it('shows terminal errors without presenting authentication as a way to recover the invite', async () => {
    vi.mocked(invitationApi.preview).mockRejectedValue(new ApiError('Liên kết mời không hợp lệ hoặc đã hết hạn.', 410))
    const onCancel = vi.fn()
    render(<InvitationPage token={'a'.repeat(43)} invalid={false} onAccepted={vi.fn()} onCancel={onCancel} />)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Liên kết mời không hợp lệ hoặc đã hết hạn.')
    expect(screen.queryByRole('heading', { name: 'Đăng nhập' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Về trang chính' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
