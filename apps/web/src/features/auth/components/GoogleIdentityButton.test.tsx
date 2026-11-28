// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { GoogleIdentityButton } from './GoogleIdentityButton'
import { useAuthStore } from '../stores/useAuthStore'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))

const clientId = 'synthetic-client.apps.googleusercontent.com'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAuthStore.setState(useAuthStore.getInitialState())
})

it('loads the configured Google button and exchanges its credential for a FlowBoard session', async () => {
  const user = { id: 'synthetic-user', email: 'synthetic@example.invalid', name: 'Synthetic User' }
  const fetchApi = vi.fn(async (path: string) => {
    if (path === '/api/auth/google/config') return Response.json({ data: { clientId } })
    if (path === '/api/auth/google') return Response.json({ data: { user, accessToken: 'synthetic-access-token' } })
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetchApi)
  const initialize = vi.fn<(config: { client_id: string; callback: (response: { credential: string }) => void }) => void>()
  const renderButton = vi.fn()
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } })

  render(<GoogleIdentityButton onCredential={useAuthStore.getState().loginWithGoogle} />)
  await waitFor(() => expect(renderButton).toHaveBeenCalledOnce())
  const [options] = initialize.mock.calls[0]
  expect(options.client_id).toBe(clientId)
  act(() => options.callback({ credential: 'synthetic-credential' }))
  await waitFor(() => expect(useAuthStore.getState()).toMatchObject({ user, isAuthenticated: true }))
  expect(fetchApi).toHaveBeenCalledWith('/api/auth/google', expect.objectContaining({
    body: JSON.stringify({ credential: 'synthetic-credential' }),
    credentials: 'include',
    method: 'POST',
  }))
})

it('keeps the fallback when the API has no Google client ID', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { clientId: null } })))
  const initialize = vi.fn()
  vi.stubGlobal('google', { accounts: { id: { initialize } } })
  render(<GoogleIdentityButton onCredential={vi.fn()} unavailable={<p>Google chưa được bật</p>} />)
  expect(await screen.findByText('Google chưa được bật')).toBeTruthy()
  expect(initialize).not.toHaveBeenCalled()
})
