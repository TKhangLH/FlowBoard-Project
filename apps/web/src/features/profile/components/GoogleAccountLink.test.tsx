// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { GoogleAccountLink } from './GoogleAccountLink'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
vi.mock('../../auth/components/GoogleIdentityButton', () => ({
  GoogleIdentityButton: ({ onCredential }: { onCredential: (credential: string) => void }) => (
    <button type="button" onClick={() => onCredential('synthetic-credential')}>Tiếp tục với Google</button>
  ),
}))

beforeEach(() => {
  useAuthStore.setState({
    user: { id: 'synthetic-user', email: 'flowboard@example.invalid', name: 'Synthetic User' },
    token: 'synthetic-access-token',
    isAuthenticated: true,
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAuthStore.setState(useAuthStore.getInitialState())
})

it('shows the saved Google email, replaces the linked card after unlink, and restores it after linking', async () => {
  const linked = { linked: true, email: 'google@example.invalid', canUnlink: true }
  const fetchApi = vi.fn(async (_path: string, init: RequestInit) =>
    Response.json({ data: init.method === 'DELETE' ? { linked: false } : linked }))
  vi.stubGlobal('fetch', fetchApi)
  const onSuccess = vi.fn()
  render(<GoogleAccountLink onSuccess={onSuccess} />)

  expect(await screen.findByText('Đã kết nối')).toBeTruthy()
  expect(screen.getByText(linked.email)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Tiếp tục với Google' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Hủy liên kết' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục với Google' }))
  await waitFor(() => expect(onSuccess).toHaveBeenLastCalledWith('Đã liên kết tài khoản Google.'))
  expect(screen.getByText('Đã kết nối')).toBeTruthy()
  expect(fetchApi.mock.calls.map(([, init]) => init.method ?? 'GET')).toEqual(['GET', 'DELETE', 'POST'])
})

it('shows the Google connection without unlink for a user with no password', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    data: { linked: true, email: 'google@example.invalid', canUnlink: false },
  })))
  render(<GoogleAccountLink onSuccess={vi.fn()} />)

  expect(await screen.findByText('Đã kết nối')).toBeTruthy()
  expect(screen.getByText('Bạn cần có mật khẩu FlowBoard để hủy liên kết Google.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Hủy liên kết' })).toBeNull()
})
