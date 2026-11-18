import { useEffect, useRef, useState } from 'react'
import { CircleCheck } from 'lucide-react'
import { useAuthStore } from '../stores/useAuthStore'
import { LoginForm } from './LoginForm'
import { RegisterForm } from './RegisterForm'
import { SocialLoginButton } from './SocialLoginButton'
import { AUTH_MESSAGES } from '../constants/auth.constants'
import { BrandLogo, ThemeToggle } from '../../../shared'
import { RESET_SUCCESS_MESSAGE } from '../services/passwordRecovery'

type SuccessSource = 'password' | 'google' | null
export type AuthMode = 'login' | 'register'

export function LoginPage({ initialMode = 'login', passwordResetComplete = false }: { initialMode?: AuthMode; passwordResetComplete?: boolean }) {
  const loginWithGoogle = useAuthStore((state) => state.loginWithGoogle)
  const isLoading = useAuthStore((state) => state.isLoading)
  const errorMessage = useAuthStore((state) => state.errorMessage)
  const clearError = useAuthStore((state) => state.clearError)

  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [prefilledEmail, setPrefilledEmail] = useState('')
  const [successSource, setSuccessSource] = useState<SuccessSource>(null)
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)

  const isGoogleSubmittingRef = useRef(false)
  const resetMessageRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (passwordResetComplete && mode === 'login') resetMessageRef.current?.focus()
  }, [passwordResetComplete, mode])

  const handleGoogleLogin = async () => {
    if (isLoading || isGoogleSubmittingRef.current) return

    isGoogleSubmittingRef.current = true
    setSuccessSource(null)
    setIsGoogleLoading(true)
    try {
      const succeeded = await loginWithGoogle()
      if (succeeded) setSuccessSource('google')
    } finally {
      isGoogleSubmittingRef.current = false
      setIsGoogleLoading(false)
    }
  }

  const switchToLogin = (email?: string) => {
    if (email) setPrefilledEmail(email)
    setSuccessSource(null)
    clearError()
    setMode('login')
  }

  const switchToRegister = () => {
    setSuccessSource(null)
    clearError()
    setMode('register')
  }

  return (
    <main
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-8 sm:py-12"
      style={{ backgroundColor: 'var(--clr-bg)' }}
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at top, rgba(99,102,241,0.15), transparent 55%)',
        }}
        aria-hidden="true"
      />

      <BrandLogo size="sm" className="absolute left-4 top-4 sm:left-6 sm:top-6" />

      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <section
        aria-labelledby="auth-title"
        className="relative w-full max-w-md rounded-2xl p-6 shadow-2xl backdrop-blur sm:p-8"
        style={{
          backgroundColor: 'var(--clr-surface-page)',
          border: '1px solid var(--clr-border)',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)',
        }}
      >
        <header className="mb-6 text-center sm:mb-8">
          <h1
            id="auth-title"
            className="text-2xl font-bold sm:text-3xl"
            style={{ color: 'var(--clr-text)' }}
          >
            {mode === 'login' ? 'Đăng nhập' : 'Đăng ký tài khoản'}
          </h1>
        </header>

        {passwordResetComplete && mode === 'login' && (
          <p ref={resetMessageRef} tabIndex={-1} role="status" className="mb-5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2.5 text-sm text-emerald-200">
            {RESET_SUCCESS_MESSAGE}
          </p>
        )}
        {mode === 'login' ? (
          <>
            <LoginForm
              initialEmail={prefilledEmail}
              showSuccess={successSource === 'password'}
              onLoginSuccess={() => setSuccessSource('password')}
              onFeedbackReset={() => setSuccessSource(null)}
            />

            <div
              className="my-6 flex items-center gap-3"
              role="separator"
              aria-label="hoặc"
            >
              <span
                className="h-px flex-1"
                style={{ backgroundColor: 'var(--clr-border)' }}
                aria-hidden="true"
              />
              <span
                className="text-xs uppercase tracking-wider"
                style={{ color: 'var(--clr-text-muted)' }}
              >
                hoặc
              </span>
              <span
                className="h-px flex-1"
                style={{ backgroundColor: 'var(--clr-border)' }}
                aria-hidden="true"
              />
            </div>

            <div className="space-y-3">
              <SocialLoginButton
                onClick={handleGoogleLogin}
                isLoading={isGoogleLoading}
                disabled={isLoading}
              />

              {successSource === 'google' && !errorMessage && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2.5 text-sm text-emerald-200"
                >
                  <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{AUTH_MESSAGES.GOOGLE_NOT_LINKED}</span>
                </div>
              )}
            </div>

            <div
              className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm"
              style={{ color: 'var(--clr-text-muted)' }}
            >
              <span>Chưa có tài khoản?</span>
              <button
                type="button"
                onClick={switchToRegister}
                className="font-medium text-indigo-400 hover:text-indigo-300 hover:underline"
              >
                Đăng ký
              </button>
            </div>
          </>
        ) : (
          <>
            <RegisterForm
              onSwitchToLogin={switchToLogin}
              onFeedbackReset={() => setSuccessSource(null)}
            />

            <div
              className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm"
              style={{ color: 'var(--clr-text-muted)' }}
            >
              <span>Đã có tài khoản?</span>
              <button
                type="button"
                onClick={() => switchToLogin()}
                className="font-medium text-indigo-400 hover:text-indigo-300 hover:underline"
              >
                Đăng nhập
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}

export default LoginPage
