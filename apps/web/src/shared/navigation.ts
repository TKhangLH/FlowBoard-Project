export function pushLocation(path: string, state: { profileFrom: string } | null = null) {
  window.history.pushState(state, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
