// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AcceptedInvitation, InvitationScope } from './features/invitations/invitationApi'
import App from './App'

const fixture = vi.hoisted(() => ({
  authenticated: true,
  scopeId: '11111111-1111-4111-8111-111111111111',
}))

vi.mock('./dataMode', () => ({ isMockMode: () => false }))
vi.mock('./features/auth', () => ({
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: fixture.authenticated }),
  LoginPage: () => <h1>Login fixture</h1>,
  PasswordRecoveryPage: ({ onResetSuccess }: { onResetSuccess?: () => void }) => <button onClick={onResetSuccess}>Reset fixture</button>,
}))
vi.mock('./features/workspaces', () => ({ WorkspacePage: () => <h1>Workspace fixture</h1> }))
vi.mock('./features/boards', () => ({ BoardLayoutPreview: () => <h1>Board preview fixture</h1> }))
vi.mock('./features/profile', () => ({
  ProfilePage: ({ onBack }: { onBack: () => void }) => <button onClick={onBack}>Back from profile fixture</button>,
}))
vi.mock('./features/invitations/InvitationDestination', () => ({
  InvitationDestination: ({ scope }: { scope: InvitationScope }) => <h1>{scope.type}:{scope.id}</h1>,
}))
vi.mock('./features/invitations/InvitationPage', () => ({
  InvitationPage: ({ onAccepted, onCancel }: { onAccepted: (accepted: AcceptedInvitation) => void; onCancel: () => void }) => <>
    <button onClick={() => onAccepted({ scopeType: 'board', scopeId: fixture.scopeId, name: 'Fixture Board', role: 'Member' })}>Accept board fixture</button>
    <button onClick={() => onAccepted({ scopeType: 'workspace', scopeId: fixture.scopeId, name: 'Fixture Workspace', role: 'MEMBER' })}>Accept workspace fixture</button>
    <button onClick={onCancel}>Cancel invite fixture</button>
  </>,
}))

beforeEach(() => {
  fixture.authenticated = true
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})
afterEach(() => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks() })

describe('App routes after merging invitations and profile navigation', () => {
  it.each(['board', 'workspace'] as const)('opens the accepted %s immediately with synchronized URL and content', scopeType => {
    window.history.replaceState(null, '', `/invite/${'a'.repeat(43)}`)
    render(<App />)
    expect(window.location.pathname).toBe('/login')
    fireEvent.click(screen.getByRole('button', { name: `Accept ${scopeType} fixture` }))
    expect(window.location.pathname).toBe(`/${scopeType === 'board' ? 'boards' : 'workspaces'}/${fixture.scopeId}`)
    expect(screen.getByRole('heading', { name: `${scopeType}:${fixture.scopeId}` })).toBeTruthy()
  })

  it('cancels an invitation and renders home at the updated path', () => {
    window.history.replaceState(null, '', `/invite/${'a'.repeat(43)}`)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel invite fixture' }))
    expect(window.location.pathname).toBe('/')
    expect(sessionStorage.getItem('flowboard-pending-invitation')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Workspace fixture' })).toBeTruthy()
  })

  it('opens profile on popstate and returns to home through its back action', () => {
    render(<App />)
    act(() => {
      window.history.pushState(null, '', '/profile')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Back from profile fixture' }))
    expect(window.location.pathname).toBe('/')
    expect(screen.getByRole('heading', { name: 'Workspace fixture' })).toBeTruthy()
  })

  it('requires login for a profile URL without authentication', () => {
    fixture.authenticated = false
    window.history.replaceState(null, '', '/profile')
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Login fixture' })).toBeTruthy()
  })

  it('returns to login after password reset', () => {
    fixture.authenticated = false
    window.history.replaceState(null, '', '/reset-password')
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset fixture' }))
    expect(window.location.pathname).toBe('/login')
    expect(screen.getByRole('heading', { name: 'Login fixture' })).toBeTruthy()
  })
})
