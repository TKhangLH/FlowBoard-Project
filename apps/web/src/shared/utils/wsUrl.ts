import { useAuthStore } from '../../features/auth/stores/useAuthStore'
import { getTabClientId } from './tabClientId'

export function resolveWsUrl(
  endpoint = '/ws',
  tokenOverride?: string | null,
  clientIdOverride?: string | null,
): string {
  const envUrl = (
    (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ?? ''
  ).trim()

  let base = envUrl
  if (!base) {
    if (typeof window !== 'undefined' && window.location) {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      base = `${protocol}//${window.location.host}`
    } else {
      base = 'ws://localhost:3000'
    }
  } else {
    base = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')
  }

  const cleanBase = base.replace(/\/+$/, '')
  const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`

  const token = tokenOverride !== undefined ? tokenOverride : useAuthStore.getState().token
  const clientId = clientIdOverride !== undefined ? clientIdOverride : getTabClientId()

  const params = new URLSearchParams()
  if (token) params.set('token', token)
  if (clientId) params.set('clientId', clientId)

  const query = params.toString() ? `?${params.toString()}` : ''

  return `${cleanBase}${cleanPath}${query}`
}
