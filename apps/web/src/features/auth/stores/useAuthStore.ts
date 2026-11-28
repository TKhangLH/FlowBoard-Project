import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { z } from 'zod'
import type { AuthErrorCode, AuthState, LoginCredentials, RegisterCredentials, User } from '../types/auth.types'
import { AUTH_ERROR_CODES, AUTH_MESSAGES } from '../constants/auth.constants'
import { apiRequest, ApiError, unwrapAuthResponse, refreshAccessToken } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { wsService } from '../../../shared/services/websocket'
import { apiSessionRevision, trackApiSession, subscribeApiSession } from '../apiSession'

interface AuthSessionResponse {
  user: User
  accessToken: string
}

interface AuthResponseEnvelope {
  data: AuthSessionResponse
}

const loginResponseSchema = z.object({
  user: z.object({
    id: z.string().min(1), email: z.string().min(1), name: z.string(),
    avatarUrl: z.string().optional(), isEmailVerified: z.boolean().optional(),
  }).passthrough(),
  accessToken: z.string().min(1),
})

async function requestLoginSession(path: string, credentials: LoginCredentials | { credential: string }) {
  const payload = await apiRequest<unknown>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  }, { refreshOnUnauthorized: false })
  return loginResponseSchema.parse(unwrapAuthResponse(payload))
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      errorMessage: null,
      errorCode: null,

      login: async (credentials: LoginCredentials): Promise<boolean> => {
        set({ isLoading: true, errorMessage: null, errorCode: null })
        try {
          const session = await requestLoginSession('/api/auth/login', credentials)

          set({
            user: session.user,
            token: session.accessToken,
            isAuthenticated: true,
            isLoading: false,
            errorMessage: null,
            errorCode: null,
          })
          return true
        } catch (error) {
          set({
            isLoading: false,
            errorCode: error instanceof ApiError && error.status === 401
              ? AUTH_ERROR_CODES.INVALID_CREDENTIALS
              : AUTH_ERROR_CODES.UNKNOWN_ERROR,
            errorMessage: error instanceof ApiError
              ? error.message
              : error instanceof TypeError
                ? 'Không thể kết nối máy chủ. Hãy kiểm tra API đang chạy.'
                : AUTH_MESSAGES.SYSTEM_ERROR,
          })
          return false
        }
      },

      register: async (credentials: RegisterCredentials): Promise<boolean> => {
        set({ isLoading: true, errorMessage: null, errorCode: null })
        try {
          const response = await apiRequest<AuthResponseEnvelope>(
            '/api/auth/register',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(credentials),
            },
            { refreshOnUnauthorized: false },
          )

          set({
            user: response.data.user,
            token: response.data.accessToken,
            isAuthenticated: true,
            isLoading: false,
            errorMessage: null,
            errorCode: null,
          })
          return true
        } catch (error) {
          const is409 = error instanceof ApiError && error.status === 409
          set({
            isLoading: false,
            errorCode: is409
              ? AUTH_ERROR_CODES.EMAIL_ALREADY_EXISTS
              : AUTH_ERROR_CODES.UNKNOWN_ERROR,
            errorMessage: error instanceof ApiError
              ? error.message
              : error instanceof TypeError
                ? 'Không thể kết nối máy chủ. Hãy kiểm tra API đang chạy.'
                : AUTH_MESSAGES.SYSTEM_ERROR,
          })
          return false
        }
      },

      loginWithGoogle: async (credential): Promise<boolean> => {
        if (get().isLoading) return false
        if (!credential) {
          set({
            errorCode: AUTH_ERROR_CODES.GOOGLE_NOT_LINKED,
            errorMessage: AUTH_MESSAGES.GOOGLE_NOT_LINKED,
          })
          return false
        }

        set({ isLoading: true, errorMessage: null, errorCode: null })
        try {
          const session = await requestLoginSession('/api/auth/google', { credential })
          set({ user: session.user, token: session.accessToken, isAuthenticated: true, isLoading: false })
          return true
        } catch (error) {
          set({
            isLoading: false,
            errorCode: AUTH_ERROR_CODES.UNKNOWN_ERROR,
            errorMessage: error instanceof ApiError ? error.message : 'Không thể đăng nhập Google. Vui lòng thử lại.',
          })
          return false
        }
      },

      logout: async () => {
        wsService.disconnect()
        const { token } = get()
        const pushFid = localStorage.getItem('flowboard-firebase-push-fid')
        localStorage.removeItem('flowboard-firebase-push-fid')
        localStorage.removeItem('flowboard-firebase-push-enabled')

        // Invalidate pending refresh and notification work before starting network cleanup.
        set({ user: null, token: null, isAuthenticated: false, errorMessage: null, errorCode: null })
        const endedSession = apiSessionRevision()

        const removePushInstallation = pushFid && token
          ? apiRequest<void>('/api/push/installations', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fid: pushFid }),
            }, { accessToken: token, refreshOnUnauthorized: false }).catch(() => {
              // Push cleanup is best effort and cannot block the logout request.
            })
          : undefined
        try {
          await apiRequest<void>(
            '/api/auth/logout',
            { method: 'POST' },
            { refreshOnUnauthorized: false },
          )
        } catch {
          if (endedSession === apiSessionRevision()) {
            set({ errorMessage: 'Không thể xác nhận đăng xuất với máy chủ. Phiên đăng nhập đã được xóa trên thiết bị này.' })
          }
        }
        await removePushInstallation
      },

      clearError: () => {
        set({ errorMessage: null, errorCode: null })
      },

      setError: (message: string | null, code: AuthErrorCode | null = null) => {
        set({ errorMessage: message, errorCode: code })
      },
    }),
    {
      name: isMockMode() ? 'flowboard-auth-storage-mock' : 'flowboard-auth-storage-v2',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        user: state.user,
        token: state.token,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
)

trackApiSession(useAuthStore)
subscribeApiSession(() => wsService.disconnect())

wsService.setAuthFailureCallback(async () => {
  const started = apiSessionRevision()
  if (!useAuthStore.getState().isAuthenticated) return false
  try {
    const token = await refreshAccessToken(started)
    if (started !== apiSessionRevision()) return false
    if (token) return true
  } catch {
    if (started !== apiSessionRevision()) return false
  }
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
  return false
})

export function getApiAuthOptions() {
  const started = apiSessionRevision()
  return {
    accessToken: useAuthStore.getState().token,
    isSessionCurrent: () => started === apiSessionRevision(),
    onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
  }
}
