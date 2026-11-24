let cachedClientId: string | null = null

export function getTabClientId(): string {
  if (cachedClientId) return cachedClientId

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const stored = window.sessionStorage.getItem('flowboard.tab_client_id')
      if (stored && stored.trim()) {
        cachedClientId = stored.trim()
        return cachedClientId
      }
      const newId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `client-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
      window.sessionStorage.setItem('flowboard.tab_client_id', newId)
      cachedClientId = newId
      return newId
    } catch {
      // Ignore sessionStorage exceptions in private browsing
    }
  }

  cachedClientId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `client-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  return cachedClientId
}
