const key = 'flowboard-pending-invitation'
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const maxAge = 30 * 60_000

/** Invitation secrets stay in this tab only, never auth persistence or logs. */
export function captureInvitation(): { token: string; invalid: boolean } | null {
  const path = window.location.pathname.replace(/\/+$/, '')
  const inviteRoute = path.startsWith('/invite/') || path === '/invite' || path === '/invitations/accept'
  if (inviteRoute) {
    const raw = path.startsWith('/invite/') ? path.slice('/invite/'.length) : new URLSearchParams(window.location.search).get('token') ?? ''
    // Strip the secret before preview/auth or any subsequent resource request.
    window.history.replaceState(null, '', '/login')
    const valid = tokenPattern.test(raw)
    try {
      sessionStorage.removeItem(key)
      if (valid) sessionStorage.setItem(key, JSON.stringify({ token: raw, savedAt: Date.now() }))
    } catch { /* In-memory state still supports login/register in this page. */ }
    return { token: valid ? raw : '', invalid: !valid }
  }
  return restoreInvitation()
}

export function restoreInvitation(): { token: string; invalid: boolean } | null {
  try {
    const stored = sessionStorage.getItem(key)
    if (!stored) return null
    const value: unknown = JSON.parse(stored)
    if (value && typeof value === 'object' && 'token' in value && typeof value.token === 'string'
      && tokenPattern.test(value.token) && 'savedAt' in value && typeof value.savedAt === 'number'
      && Date.now() - value.savedAt >= 0 && Date.now() - value.savedAt < maxAge) return { token: value.token, invalid: false }
  } catch { /* Treat unavailable/invalid storage as no pending invitation. */ }
  clearInvitation()
  return null
}

export function clearInvitation() {
  try { sessionStorage.removeItem(key) } catch { /* No storage available. */ }
}
