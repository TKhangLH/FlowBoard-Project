import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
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

export function LoginPage({ initialMode = 'login', passwordResetComplete = false, embedded = false }: { initialMode?: AuthMode; passwordResetComplete?: boolean; embedded?: boolean }) {
  const loginWithGoogle = useAuthStore((state) => state.loginWithGoogle)
  const isLoading = useAuthStore((state) => state.isLoading)
  const errorMessage = useAuthStore((state) => state.errorMessage)
  const clearError = useAuthStore((state) => state.clearError)

  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [prefilledEmail, setPrefilledEmail] = useState('')
  const [successSource, setSuccessSource] = useState<SuccessSource>(null)
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)
  const [slideDirection, setSlideDirection] = useState<AuthMode | null>(null)

  const isGoogleSubmittingRef = useRef(false)
  const modeTransitionRef = useRef<ViewTransition | null>(null)
  const resetMessageRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (passwordResetComplete && mode === 'login') resetMessageRef.current?.focus()
  }, [passwordResetComplete, mode])
  useEffect(() => () => {
    if (modeTransitionRef.current) {
      modeTransitionRef.current.skipTransition()
      delete document.documentElement.dataset.invitationAuthDirection
    }
  }, [])

  const changeMode = (next: AuthMode) => {
    if (next === mode) return
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!embedded || reduceMotion) {
      setSlideDirection(null)
      setMode(next)
      return
    }
    if (typeof document.startViewTransition !== 'function') {
      setSlideDirection(next)
      setMode(next)
      return
    }
    modeTransitionRef.current?.skipTransition()
    document.documentElement.dataset.invitationAuthDirection = next
    const transition = document.startViewTransition(() => {
      flushSync(() => { setSlideDirection(null); setMode(next) })
    })
    modeTransitionRef.current = transition
    void transition.ready.catch(() => {})
    const finish = () => {
      if (modeTransitionRef.current !== transition) return
      modeTransitionRef.current = null
      delete document.documentElement.dataset.invitationAuthDirection
    }
    void transition.finished.then(finish, finish)
  }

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
    changeMode('login')
  }

  const switchToRegister = () => {
    setSuccessSource(null)
    clearError()
    changeMode('register')
  }

  const Container = embedded ? 'div' : 'main'
  const Heading = embedded ? 'h2' : 'h1'

  return (
    <Container
      className={embedded ? 'invitation-auth' : 'relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-8 sm:py-12'}
      style={embedded ? undefined : { backgroundColor: 'var(--clr-bg)' }}
    >
      {!embedded && <><div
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
      </div></>}

      <section
        key={embedded ? mode : undefined}
        data-auth-slide={embedded ? slideDirection ?? undefined : undefined}
        aria-labelledby="auth-title"
        className={embedded ? 'invitation-auth-panel' : 'relative w-full max-w-md rounded-2xl p-6 shadow-2xl backdrop-blur sm:p-8'}
        style={embedded ? undefined : {
          backgroundColor: 'var(--clr-surface-page)',
          border: '1px solid var(--clr-border)',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)',
        }}
      >
        <header className={embedded ? 'invitation-auth-heading' : 'mb-6 text-center sm:mb-8'}>
          <Heading
            id="auth-title"
            className="text-2xl font-bold sm:text-3xl"
            style={{ color: 'var(--clr-text)' }}
          >
            {mode === 'login' ? 'Đăng nhập' : 'Đăng ký tài khoản'}
          </Heading>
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
                className="font-medium hover:underline"
                style={{ color: 'var(--clr-link)' }}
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
                className="font-medium hover:underline"
                style={{ color: 'var(--clr-link)' }}
              >
                Đăng nhập
              </button>
            </div>
          </>
        )}
      </section>
    </Container>
  )
}

export default LoginPage
