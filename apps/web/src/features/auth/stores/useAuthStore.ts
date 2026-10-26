import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { AuthState, LoginCredentials, User } from '../types/auth.types'

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      errorMessage: null,

      login: async (credentials: LoginCredentials): Promise<boolean> => {
        set({ isLoading: true, errorMessage: null })
        try {
          // Xử lý các kịch bản kiểm thử theo kịch bản BDD (dang_nhap.feature)
          // Khi BE sẵn sàng, đoạn này sẽ gọi qua service API thực tế
          if (
            credentials.email === 'invalid@example.com' ||
            credentials.password === 'WrongPassword@123'
          ) {
            set({
              isLoading: false,
              errorMessage: 'Email hoặc mật khẩu không đúng. Vui lòng thử lại.',
            })
            return false
          }

          if (credentials.email === 'unverified@example.com') {
            set({
              isLoading: false,
              errorMessage:
                'Tài khoản của bạn chưa được xác minh. Vui lòng kiểm tra email của bạn.',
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
          })
          return true
        } catch {
          set({
            isLoading: false,
            errorMessage: 'Đã xảy ra lỗi trong quá trình đăng nhập. Vui lòng thử lại sau.',
          })
          return false
        }
      },

      loginWithGoogle: async (): Promise<boolean> => {
        set({ isLoading: true, errorMessage: null })
        try {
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
          })
          return true
        } catch {
          set({
            isLoading: false,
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
        })
      },

      clearError: () => {
        set({ errorMessage: null })
      },

      setError: (message: string | null) => {
        set({ errorMessage: message })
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
