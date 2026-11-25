import { useAuthStore } from '../auth/stores/useAuthStore'

let revision = 0
let refreshing = false
const listeners = new Set<() => void>()
useAuthStore.subscribe((state, previous) => {
  if (state.user?.id !== previous.user?.id || state.isAuthenticated !== previous.isAuthenticated
    || (!refreshing && state.token !== previous.token)) {
    revision++
    listeners.forEach(listener => listener())
  }
})
export const searchSessionRevision = () => revision
export const subscribeSearchSession = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function searchAuthOptions() {
  const session = useAuthStore.getState()
  const started = revision
  return {
    accessToken: session.token,
    isSessionCurrent: () => started === revision,
    refreshScope: `search:${started}`,
    onAccessToken: (token: string) => {
      refreshing = true
      try { useAuthStore.setState({ token }) } finally { refreshing = false }
    },
    onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
  }
}
