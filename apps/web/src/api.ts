import { isMockMode } from './dataMode'
import { mockApiRequest } from './mock/mockApi'
import { getTabClientId } from './shared/utils/tabClientId'
import { apiSessionRevision, currentApiAccessToken, publishApiAccessToken } from './features/auth/apiSession'

const API_BASE_URL = (
  (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ?? ''
)
  .trim()
  .replace(/\/+$/, '')

export function resolveApiUrl(path: string): string {
  if (!API_BASE_URL || /^https?:\/\//i.test(path)) return path
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: unknown

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

interface ApiRequestOptions {
  /** Alternate byte transport; the client still owns headers, session and 401 refresh. */
  transport?: (url: string, init: RequestInit) => Promise<Response>
  isSessionCurrent?: () => boolean
  accessToken?: string | null
  onAccessToken?: (token: string) => void
  onUnauthorized?: () => void
  refreshOnUnauthorized?: boolean
}

interface ErrorPayload {
  code?: unknown
  message?: unknown
  details?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

const refreshRequests = new Map<number, Promise<string | null>>()
const authCookiePaths = new Set([
  '/api/auth/login', '/api/auth/google', '/api/auth/register', '/api/auth/logout', '/api/auth/reset-password',
])
let authCookieTail: Promise<void> | undefined

function serializeAuthCookieMutation<T>(request: () => Promise<T>): Promise<T> {
  // The browser applies Set-Cookie before application code can ignore stale responses.
  const preceding: Promise<unknown>[] = [...refreshRequests.values()]
  if (authCookieTail) preceding.push(authCookieTail)
  const result = preceding.length > 0 ? Promise.allSettled(preceding).then(request) : request()
  const tail = result.then(() => {}, () => {})
  authCookieTail = tail
  void tail.then(() => {
    if (authCookieTail === tail) authCookieTail = undefined
  })
  return result
}

// Keep Auth compatibility local; other callers own their data envelopes.
export function unwrapAuthResponse(payload: unknown): unknown {
  return isRecord(payload) && 'data' in payload ? payload.data : payload
}

export async function refreshAccessToken(session: number): Promise<string | null> {
  let refreshRequest = refreshRequests.get(session)
  if (!refreshRequest) {
    const startRefresh = async () => {
      if (session !== apiSessionRevision()) return null
      const response = await fetch(resolveApiUrl('/api/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
      })
      if (!response.ok) return null
      const payload = unwrapAuthResponse(await response.json())
      if (
        isRecord(payload) &&
        typeof payload.accessToken === 'string' && payload.accessToken.length > 0
      ) {
        publishApiAccessToken(session, payload.accessToken)
        return payload.accessToken
      }
      throw new Error('API refresh response did not contain an access token.')
    }
    // Pending account changes must settle first. Refreshes for distinct revisions remain independent.
    refreshRequest = (authCookieTail ? authCookieTail.then(startRefresh) : startRefresh()).finally(() => {
      refreshRequests.delete(session)
    })
    refreshRequests.set(session, refreshRequest)
  }

  return refreshRequest
}

/** Refreshes the current auth session token once, deduplicated per session revision. */
export function refreshSessionToken(): Promise<string | null> {
  return refreshAccessToken(apiSessionRevision())
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const rawText = await response.text()
    if (rawText) {
      const parsed: unknown = (() => {
        try {
          return JSON.parse(rawText)
        } catch {
          return rawText
        }
      })()

      if (isRecord(parsed)) {
        const payload = (isRecord(parsed.error) ? parsed.error : parsed) as ErrorPayload
        const message = payload.message
        if (typeof message === 'string' && message.trim()) {
          return new ApiError(message, response.status,
            typeof payload.code === 'string' ? payload.code : undefined,
            payload.details)
        }
      }

      if (typeof parsed === 'string' && parsed.trim()) {
        return new ApiError(parsed.trim(), response.status)
      }
    }
  } catch {
    // Ignore body parsing issues and fall back to the generic status message below.
  }

  return new ApiError(`Yêu cầu API thất bại (${response.status}).`, response.status)
}

export function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {},
): Promise<T> {
  if (init.method === 'POST' && authCookiePaths.has(path)) {
    return serializeAuthCookieMutation(() => sendApiRequest<T>(path, init, {
      ...options, refreshOnUnauthorized: false,
    }))
  }
  return sendApiRequest<T>(path, init, options)
}

async function sendApiRequest<T>(
  path: string,
  init: RequestInit,
  options: ApiRequestOptions,
): Promise<T> {
  const session = apiSessionRevision()
  const tokenAtStart = currentApiAccessToken()
  const canRefresh = options.refreshOnUnauthorized !== false
  const checkSession = () => {
    if ((canRefresh && apiSessionRevision() !== session) || options.isSessionCurrent?.() === false) {
      throw new ApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'SESSION_CHANGED')
    }
  }
  const send = (accessToken?: string | null) => {
    checkSession()
    const headers = new Headers(init.headers)
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    const tabClientId = getTabClientId()
    if (tabClientId && !headers.has('X-Client-Id')) {
      headers.set('X-Client-Id', tabClientId)
    }

    const requestInit = { ...init, headers, credentials: 'include' as const }
    return isMockMode()
      ? mockApiRequest(path, requestInit)
      : (options.transport ?? fetch)(resolveApiUrl(path), requestInit)
  }

  let response = await send(options.accessToken)
  checkSession()
  if (response.status === 401 && canRefresh) {
    init.signal?.throwIfAborted()
    // A late 401 can arrive after another request already rotated the token.
    const currentToken = currentApiAccessToken()
    const refreshedToken = currentToken && currentToken !== tokenAtStart
      ? currentToken : await refreshAccessToken(session)
    checkSession()
    init.signal?.throwIfAborted()
    if (refreshedToken) {
      options.onAccessToken?.(refreshedToken)
      response = await send(refreshedToken)
      checkSession()
    }
  }

  if (!response.ok) {
    const error = await toApiError(response)
    checkSession()
    if (error.status === 401) options.onUnauthorized?.()
    throw error
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
