// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from '../auth/components/LoginPage'
import { useAuthStore } from '../auth/stores/useAuthStore'

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition')
const installTransition = (value: unknown) => Object.defineProperty(document, 'startViewTransition', { configurable: true, value })

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false,
    isLoading: false, errorMessage: null, errorCode: null })
  installTransition(undefined)
})
afterEach(() => {
  cleanup()
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition)
  else Reflect.deleteProperty(document, 'startViewTransition')
  delete document.documentElement.dataset.invitationAuthDirection
  vi.unstubAllGlobals()
})

describe('embedded invitation authentication transitions', () => {
  it('switches one accessible form in each direction using native snapshots and clears transition state', async () => {
    const start = vi.fn((update: () => void) => {
      update()
      return { ready: Promise.resolve(), finished: Promise.resolve(), skipTransition: vi.fn() }
    })
    installTransition(start)
    render(<LoginPage embedded />)
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))
    expect(document.documentElement.dataset.invitationAuthDirection).toBe('register')
    expect(screen.getByRole('heading', { name: 'Đăng ký tài khoản' })).toBeTruthy()
    expect(screen.getByLabelText('Email')).toBeTruthy()
    expect(document.querySelectorAll('form')).toHaveLength(1)
    await waitFor(() => expect(document.documentElement.dataset.invitationAuthDirection).toBeUndefined())
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
    expect(document.documentElement.dataset.invitationAuthDirection).toBe('login')
    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeTruthy()
    await waitFor(() => expect(document.documentElement.dataset.invitationAuthDirection).toBeUndefined())
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('switches immediately without snapshots or sliding when reduced motion is requested', () => {
    const start = vi.fn()
    installTransition(start)
    vi.mocked(window.matchMedia).mockReturnValue({ matches: true } as MediaQueryList)
    render(<LoginPage embedded />)
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))
    expect(screen.getByRole('heading', { name: 'Đăng ký tài khoản' })).toBeTruthy()
    expect(start).not.toHaveBeenCalled()
    expect(document.querySelector('[data-auth-slide]')).toBeNull()
  })

  it('keeps both forms usable without native transition support', () => {
    render(<LoginPage embedded />)
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))
    expect(document.querySelector('[data-auth-slide="register"]')).toBeTruthy()
    expect(screen.getByLabelText('Tên đầy đủ')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
    expect(document.querySelector('[data-auth-slide="login"]')).toBeTruthy()
    expect(screen.getByLabelText('Email')).toBeTruthy()
    expect(document.querySelectorAll('form')).toHaveLength(1)
  })

  it('preserves standalone login behavior without starting an invitation transition', () => {
    const start = vi.fn()
    installTransition(start)
    render(<LoginPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))
    expect(screen.getByRole('heading', { name: 'Đăng ký tài khoản', level: 1 })).toBeTruthy()
    expect(start).not.toHaveBeenCalled()
    expect(document.querySelector('[data-auth-slide]')).toBeNull()
  })
})
