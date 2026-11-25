import { useAuthStore } from '../../auth/stores/useAuthStore'
let revision = 0
let refreshing = false
const listeners = new Set<() => void>()
useAuthStore.subscribe((state, previous) => {
  if (state.user !== previous.user || state.isAuthenticated !== previous.isAuthenticated || (!refreshing && state.token !== previous.token)) {
    revision++
    listeners.forEach(listener => listener())
  }
})
export const attachmentSessionRevision = () => revision
export const subscribeAttachmentSession = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export function attachmentAuthOptions() {
  const session = useAuthStore.getState()
  const started = revision
  return {
    accessToken: session.token,
    isSessionCurrent: () => started === revision,
    refreshScope: `attachments:${started}`,
    onAccessToken: (token: string) => {
      refreshing = true
      try { useAuthStore.setState({ token }) } finally { refreshing = false }
    },
    onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
  }
}
