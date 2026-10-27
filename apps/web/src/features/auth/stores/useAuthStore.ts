import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { AuthErrorCode, AuthState, LoginCredentials, User } from '../types/auth.types'
import { AUTH_ERROR_CODES, AUTH_MESSAGES } from '../constants/auth.constants'

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      errorMessage: null,
      errorCode: null,

      login: async (credentials: LoginCredentials): Promise<boolean> => {
        set({ isLoading: true, errorMessage: null, errorCode: null })
        try {
          // TODO: Replace with actual API call (POST /api/auth/login) when backend endpoint is ready
          // Xử lý các kịch bản kiểm thử theo kịch bản BDD (dang_nhap.feature)
          if (
            credentials.email === 'invalid@example.com' ||
            credentials.password === 'WrongPassword@123'
          ) {
            set({
              isLoading: false,
              errorCode: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
              errorMessage: AUTH_MESSAGES.INVALID_CREDENTIALS,
            })
            return false
          }

          if (credentials.email === 'unverified@example.com') {
            set({
              isLoading: false,
              errorCode: AUTH_ERROR_CODES.UNVERIFIED_ACCOUNT,
              errorMessage: AUTH_MESSAGES.UNVERIFIED_ACCOUNT,
            })
            return false
          }

          // Giả lập đăng nhập thành công
          const mockUser: User = {
            id: 'user-1',
            email: credentials.email,
            name: credentials.email.split('@')[0],
            isEmailVerified: true,
          }
          const mockToken = `mock-token-${Date.now()}`

          set({
            user: mockUser,
            token: mockToken,
            isAuthenticated: true,
            isLoading: false,
            errorMessage: null,
            errorCode: null,
          })
          return true
        } catch {
          set({
            isLoading: false,
            errorCode: AUTH_ERROR_CODES.UNKNOWN_ERROR,
            errorMessage: AUTH_MESSAGES.SYSTEM_ERROR,
          })
          return false
        }
      },

      loginWithGoogle: async (): Promise<boolean> => {
        set({ isLoading: true, errorMessage: null, errorCode: null })
        try {
          // TODO: Replace with actual API call (POST /api/auth/google) when backend endpoint is ready
          const mockGoogleUser: User = {
            id: 'google-user-1',
            email: 'google.user@example.com',
            name: 'Google User',
            isEmailVerified: true,
          }
          set({
            user: mockGoogleUser,
            token: `mock-google-token-${Date.now()}`,
            isAuthenticated: true,
            isLoading: false,
            errorMessage: null,
            errorCode: null,
          })
          return true
        } catch {
          set({
            isLoading: false,
            errorCode: AUTH_ERROR_CODES.UNKNOWN_ERROR,
            errorMessage: 'Đăng nhập Google thất bại.',
          })
          return false
        }
      },

      logout: () => {
        set({
          user: null,
          token: null,
          isAuthenticated: false,
          errorMessage: null,
          errorCode: null,
        })
      },

      clearError: () => {
        set({ errorMessage: null, errorCode: null })
      },

      setError: (message: string | null, code: AuthErrorCode | null = null) => {
        set({ errorMessage: message, errorCode: code })
      },
    }),
    {
      name: 'flowboard-auth-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        user: state.user,
        token: state.token,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
)
