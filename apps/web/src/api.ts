import { isMockMode } from './dataMode'
import { mockApiRequest } from './mock/mockApi'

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

let refreshRequest: Promise<string | null> | null = null

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshRequest) {
    refreshRequest = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (response) => {
        if (!response.ok) return null
        const payload: unknown = await response.json()
        const session = isRecord(payload) && isRecord(payload.data) ? payload.data : payload
        if (
          isRecord(session) &&
          'accessToken' in session &&
          typeof session.accessToken === 'string'
        ) {
          return session.accessToken
        }
        throw new Error('API refresh response did not contain an access token.')
      })
      .finally(() => {
        refreshRequest = null
      })
  }

  return refreshRequest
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

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {},
): Promise<T> {
  const send = (accessToken?: string | null) => {
    const headers = new Headers(init.headers)
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)

    const requestInit = { ...init, headers, credentials: 'include' as const }
    return isMockMode() ? mockApiRequest(path, requestInit) : fetch(path, requestInit)
  }

  let response = await send(options.accessToken)
  if (response.status === 401 && options.refreshOnUnauthorized !== false) {
    const refreshedToken = await refreshAccessToken()
    if (refreshedToken) {
      options.onAccessToken?.(refreshedToken)
      response = await send(refreshedToken)
    }
  }

  if (!response.ok) {
    const error = await toApiError(response)
    if (error.status === 401) options.onUnauthorized?.()
    throw error
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
