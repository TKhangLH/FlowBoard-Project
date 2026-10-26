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

export interface AuthState {
  user: User | null
  token: string | null
  isAuthenticated: boolean
  isLoading: boolean
  errorMessage: string | null

  // Actions
  login: (credentials: LoginCredentials) => Promise<boolean>
  loginWithGoogle: () => Promise<boolean>
  logout: () => void
  clearError: () => void
  setError: (message: string | null) => void
}
