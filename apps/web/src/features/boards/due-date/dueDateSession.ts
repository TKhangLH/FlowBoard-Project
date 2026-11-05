import { useAuthStore } from '../../auth/stores/useAuthStore'

let revision = 0
let refreshing = false
useAuthStore.subscribe((state, previous) => {
  if (state.user !== previous.user || state.isAuthenticated !== previous.isAuthenticated
    || (!refreshing && state.token !== previous.token)) revision++
})

export const dueDateSessionRevision = () => revision
export function setDueDateAccessToken(token: string) {
  refreshing = true
  try { useAuthStore.setState({ token }) } finally { refreshing = false }
}
