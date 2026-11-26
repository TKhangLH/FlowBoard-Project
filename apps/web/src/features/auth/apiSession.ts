import type { StoreApi } from 'zustand'
import type { AuthState } from './types/auth.types'

let authStore: StoreApi<AuthState> | undefined
let revision = 0
let publishingToken: string | undefined
const listeners = new Set<() => void>()

export function trackApiSession(store: StoreApi<AuthState>) {
  authStore = store
  store.subscribe((state, previous) => {
    if (state.user?.id === previous.user?.id && state.isAuthenticated === previous.isAuthenticated
      && (state.token === previous.token || state.token === publishingToken)) return
    revision++
    listeners.forEach(listener => listener())
  })
}

export const apiSessionRevision = () => revision
export const currentApiAccessToken = () => authStore?.getState().token ?? null
export function subscribeApiSession(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function publishApiAccessToken(started: number, token: string) {
  const session = authStore?.getState()
  if (!authStore || started !== revision || !session?.isAuthenticated || session.token === token) return
  publishingToken = token
  try {
    authStore.setState({ token })
  } finally {
    publishingToken = undefined
  }
}
