import { useRef, useState } from 'react'
import { CircleCheck } from 'lucide-react'
import { useAuthStore } from '../stores/useAuthStore'
import { LoginForm } from './LoginForm'
import { SocialLoginButton } from './SocialLoginButton'

const GOOGLE_SUCCESS_MESSAGE =
  'Đăng nhập Google mô phỏng thành công — chưa kết nối OAuth và trang bảng điều khiển'

type SuccessSource = 'password' | 'google' | null

export function LoginPage() {
  const loginWithGoogle = useAuthStore((state) => state.loginWithGoogle)
  const isLoading = useAuthStore((state) => state.isLoading)
  const errorMessage = useAuthStore((state) => state.errorMessage)

  const [successSource, setSuccessSource] = useState<SuccessSource>(null)
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)

  const isGoogleSubmittingRef = useRef(false)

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

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.18),transparent_55%)] px-4 py-8 sm:py-12">
      <section
        aria-labelledby="login-title"
        className="w-full max-w-md rounded-2xl border border-gray-800 bg-gray-900/70 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-8"
      >
        <header className="mb-6 text-center sm:mb-8">
          <p className="text-sm font-semibold tracking-wide text-indigo-400">FlowBoard</p>
          <h1 id="login-title" className="mt-2 text-2xl font-bold text-gray-50 sm:text-3xl">
            Đăng nhập
          </h1>
        </header>

        <LoginForm
          showSuccess={successSource === 'password'}
          onLoginSuccess={() => setSuccessSource('password')}
          onFeedbackReset={() => setSuccessSource(null)}
        />

        <div className="my-6 flex items-center gap-3" role="separator" aria-label="hoặc">
          <span className="h-px flex-1 bg-gray-800" aria-hidden="true" />
          <span className="text-xs uppercase tracking-wider text-gray-500">hoặc</span>
          <span className="h-px flex-1 bg-gray-800" aria-hidden="true" />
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
              <span>{GOOGLE_SUCCESS_MESSAGE}</span>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-gray-400">
          <span>Chưa có tài khoản?</span>
          <button
            type="button"
            disabled
            aria-describedby="signup-note"
            className="cursor-not-allowed font-medium text-gray-500"
          >
            Đăng ký
          </button>
          <span id="signup-note" className="rounded bg-gray-800 px-1.5 py-0.5 text-xs text-gray-400">
            Sắp có
          </span>
        </div>
      </section>
    </main>
  )
}

export default LoginPage
