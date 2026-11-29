// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../../App'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../stores/useAuthStore'
import { INVALID_RESET_LINK_MESSAGE, RECOVERY_SENT_MESSAGE, RESET_SUCCESS_MESSAGE } from '../services/passwordRecovery'
import { PasswordRecoveryPage } from './PasswordRecoveryPage'

const fetchMock = vi.fn<typeof fetch>()
const syntheticPassword = 'Example-Password42!'
const syntheticToken = 'synthetic-reset-token'

function submit() { fireEvent.submit(screen.getByRole('form')) }
function fillPasswords(password = syntheticPassword, confirmation = password) {
  fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), { target: { value: confirmation } })
}
function openReset(token = syntheticToken) {
  window.history.replaceState(null, '', `/reset-password${token ? `?token=${token}` : ''}`)
  return render(<StrictMode><PasswordRecoveryPage mode="reset" /></StrictMode>)
}

beforeEach(() => {
  window.history.replaceState(null, '', '/forgot-password')
  localStorage.clear()
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false, isLoading: false, errorCode: null, errorMessage: null })
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('PBI-042 password recovery', () => {
  it('rejects invalid email locally and focuses its input', () => {
    render(<PasswordRecoveryPage mode="forgot" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'invalid' } })
    submit()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText('Vui lòng nhập email hợp lệ.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Email'))
  })

  it.each(['member@example.test', 'unknown@example.test'])(
    'uses the same success message for %s and ignores server account details', async email => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Private backend detail' }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      }))
      render(<PasswordRecoveryPage mode="forgot" />)
      fireEvent.change(screen.getByLabelText('Email'), { target: { value: ` ${email} ` } })
      submit()
      expect(await screen.findByText(RECOVERY_SENT_MESSAGE)).toBeTruthy()
      expect(screen.queryByText('Private backend detail')).toBeNull()
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/forgot-password', expect.objectContaining({
        method: 'POST', credentials: 'include', body: JSON.stringify({ email }),
      }))
    },
  )

  it('prevents duplicate submits while the request is pending', async () => {
    let resolve!: (response: Response) => void
    fetchMock.mockReturnValue(new Promise<Response>(done => { resolve = done }))
    render(<PasswordRecoveryPage mode="forgot" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'member@example.test' } })
    submit(); submit()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((screen.getByRole('button', { name: 'Đang gửi...' }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => { resolve(new Response(null, { status: 204 })) })
    expect(await screen.findByText(RECOVERY_SENT_MESSAGE)).toBeTruthy()
  })

  it.each([429, 404, 500])('shows a safe, retryable message for HTTP %s', async status => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Account exists' }), {
      status, headers: { 'Content-Type': 'application/json' },
    }))
    render(<PasswordRecoveryPage mode="forgot" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'member@example.test' } })
    submit()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).not.toContain('Account exists')
    expect(alert.textContent).toContain(status === 429 ? 'quá nhiều' : status === 404 ? 'chưa khả dụng' : 'thử lại')
    expect(screen.queryByText(RECOVERY_SENT_MESSAGE)).toBeNull()
    await waitFor(() => expect((screen.getByRole('button', { name: 'Gửi liên kết đặt lại mật khẩu' }) as HTMLButtonElement).disabled).toBe(false))
  })

  it('allows retry after a network failure', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network failure'))
    render(<PasswordRecoveryPage mode="forgot" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'member@example.test' } })
    submit()
    expect(await screen.findByRole('alert')).toBeTruthy()
    submit()
    expect(await screen.findByText(RECOVERY_SENT_MESSAGE)).toBeTruthy()
  })

  it('shows a missing token error with a link to request a new one', () => {
    openReset('')
    expect(screen.getByRole('alert').textContent).toContain(INVALID_RESET_LINK_MESSAGE)
    expect(screen.queryByRole('form')).toBeNull()
    expect(screen.getByRole('link', { name: 'Yêu cầu liên kết mới' }).getAttribute('href')).toBe('/forgot-password')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('removes the token from the URL, rejects weak passwords and confirmation mismatch', () => {
    openReset()
    expect(window.location.search).toBe('')
    fillPasswords('short')
    submit()
    expect(screen.getByText('Mật khẩu phải có ít nhất 8 ký tự.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Mật khẩu mới'))
    fillPasswords(syntheticPassword, 'Different-Password42!')
    submit()
    expect(screen.getByText('Xác nhận mật khẩu không khớp.')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the reset payload once without refreshing on 401', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    openReset()
    fillPasswords()
    submit()
    expect(await screen.findByText(INVALID_RESET_LINK_MESSAGE)).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/reset-password', expect.objectContaining({
      body: JSON.stringify({ token: syntheticToken, password: syntheticPassword, confirmPassword: syntheticPassword }),
    }))
  })

  it.each([400, 410])('shows the expired/used token message for HTTP %s', async status => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: 'INVALID_REQUEST', message: INVALID_RESET_LINK_MESSAGE } }), {
      status, headers: { 'Content-Type': 'application/json' },
    }))
    openReset(); fillPasswords(); submit()
    expect(await screen.findByText(INVALID_RESET_LINK_MESSAGE)).toBeTruthy()
    expect(screen.queryByLabelText('Mật khẩu mới')).toBeNull()
  })

  it('clears the cached login after success without automatically signing in', async () => {
    useAuthStore.setState({ isAuthenticated: true, token: 'synthetic-session' })
    openReset(); fillPasswords(); submit()
    expect(await screen.findByText(RESET_SUCCESS_MESSAGE)).toBeTruthy()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().token).toBeNull()
    expect(screen.queryByLabelText('Mật khẩu mới')).toBeNull()
    expect(localStorage.getItem('flowboard-auth-storage-mock') ?? '').not.toContain(syntheticToken)
    expect(screen.getByRole('link', { name: 'Quay lại đăng nhập' }).getAttribute('href')).toBe('/login')
  })

  it('routes reset links even with a cached authenticated session', () => {
    useAuthStore.setState({ isAuthenticated: true })
    window.history.replaceState(null, '', `/reset-password?token=${syntheticToken}`)
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Đặt lại mật khẩu' })).toBeTruthy()
    expect(window.location.search).toBe('')
  })

  it('preserves the form for BE validation errors sharing the token error status', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'INVALID_REQUEST', message: 'Mật khẩu không khớp' } }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    }))
    openReset(); fillPasswords(); submit()
    expect(await screen.findByText('Mật khẩu không khớp')).toBeTruthy()
    expect(screen.getByLabelText('Mật khẩu mới')).toBeTruthy()
    expect(screen.queryByText(INVALID_RESET_LINK_MESSAGE)).toBeNull()
    submit()
    expect(await screen.findByText(RESET_SUCCESS_MESSAGE)).toBeTruthy()
  })

  it.each([200, 503])('redirects to login with focused success feedback after reset when Google config returns %i', async googleConfigStatus => {
    fetchMock.mockImplementation(async (input) => {
      if (input === '/api/auth/google/config') {
        return googleConfigStatus === 200
          ? Response.json({ data: { clientId: null } })
          : Response.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Google config unavailable' } }, { status: 503 })
      }
      if (input === '/api/auth/reset-password') return new Response(null, { status: 204 })
      throw new Error('Unexpected request during reset and redirect')
    })

    window.history.replaceState(null, '', `/reset-password?token=${syntheticToken}`)
    render(<App />)
    fillPasswords(); submit()
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
    if (googleConfigStatus === 503) {
      await screen.findByText('Tạm thời không thể tải đăng nhập Google. Hãy thử tải lại trang.')
    }
    const feedback = screen.getByText(RESET_SUCCESS_MESSAGE, { selector: '[role="status"]' })
    expect(document.activeElement).toBe(feedback)
  })

  it('connects the login link and the direct forgot-password route', () => {
    window.history.replaceState(null, '', '/login')
    const view = render(<App />)
    expect(screen.getByRole('link', { name: 'Quên mật khẩu?' }).getAttribute('href')).toBe('/forgot-password')
    view.unmount()
    window.history.replaceState(null, '', '/forgot-password')
    render(<App />)
    expect(screen.getByRole('form', { name: 'Quên mật khẩu' })).toBeTruthy()
  })
})
