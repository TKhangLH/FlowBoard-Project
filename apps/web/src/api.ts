import { isMockMode } from './dataMode'
import { mockApiRequest } from './mock/mockApi'

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface ApiRequestOptions {
  accessToken?: string | null
  onAccessToken?: (token: string) => void
  onUnauthorized?: () => void
  refreshOnUnauthorized?: boolean
}

interface ErrorPayload {
  message?: unknown
  error?: { message?: unknown } | null
}

let refreshRequest: Promise<string | null> | null = null

// Auth success replies are flat in the old API and wrapped by the newer BE.
// Keep this opt-in: workspace/board callers already handle their own data field.
export function unwrapAuthResponse(payload: unknown): unknown {
  return typeof payload === 'object' && payload !== null && 'data' in payload
    ? payload.data : payload
}

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshRequest) {
    refreshRequest = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (response) => {
        if (!response.ok) return null
        const payload = unwrapAuthResponse(await response.json())
        if (
          typeof payload === 'object' &&
          payload !== null &&
          'accessToken' in payload &&
          typeof payload.accessToken === 'string' && payload.accessToken.length > 0
        ) {
          return payload.accessToken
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
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    const payload: ErrorPayload = await response.json()
    const message = payload.message ?? payload.error?.message
    if (typeof message === 'string') {
      return new ApiError(message, response.status)
    }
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
