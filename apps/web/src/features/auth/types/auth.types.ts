export interface User {
  id: string
  email: string
  name: string
  avatarUrl?: string
  isEmailVerified?: boolean
}

export interface LoginCredentials {
  email: string
  password: string
}

export interface RegisterCredentials {
  fullName: string
  email: string
  password: string
  confirmPassword?: string
}

export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'UNVERIFIED_ACCOUNT'
  | 'GOOGLE_NOT_LINKED'
  | 'EMAIL_ALREADY_EXISTS'
  | 'UNKNOWN_ERROR'

export interface AuthState {
  user: User | null
  token: string | null
  isAuthenticated: boolean
  isLoading: boolean
  errorMessage: string | null
  errorCode: AuthErrorCode | null

  // Actions
  login: (credentials: LoginCredentials) => Promise<boolean>
  register: (credentials: RegisterCredentials) => Promise<boolean>
  loginWithGoogle: (credential?: string) => Promise<boolean>
  logout: () => Promise<void>
  clearError: () => void
  setError: (message: string | null, code?: AuthErrorCode | null) => void
}
