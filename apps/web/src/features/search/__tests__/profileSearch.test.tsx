// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../../../App'
import { useAuthStore } from '../../auth/stores/useAuthStore'

vi.mock('../../profile/api/userProfileApi', () => ({ userProfileApi: { getProfile: () => new Promise(() => {}) } }))
vi.mock('../../profile/components/EmailNotificationSettingsSection', () => ({ EmailNotificationSettingsSection: () => null }))

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('/profile mounts one searchable Header and one hotkey handler, including from the profile form', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  window.history.replaceState(null, '', '/profile')
  useAuthStore.setState({ isAuthenticated: true, token: 'synthetic', user: {
    id: '00000000-0000-4000-8000-000000000001', name: 'Synthetic', email: 'synthetic@example.invalid',
  } })
  const add = vi.spyOn(document, 'addEventListener')
  const view = render(<App />)
  expect(screen.getByRole('heading', { name: 'Hồ sơ cá nhân' })).toBeTruthy()
  expect(screen.getAllByRole('combobox')).toHaveLength(1)
  expect(add.mock.calls.filter(call => call[0] === 'keydown')).toHaveLength(1)
  const name = screen.getByLabelText('Tên hiển thị')
  name.focus()
  fireEvent.keyDown(name, { key: 'k', ctrlKey: true })
  expect(document.activeElement).toBe(screen.getByRole('combobox'))
  expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('true')
  view.unmount()
  add.mockRestore()
})
