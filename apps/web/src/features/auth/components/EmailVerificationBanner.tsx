import { useState, useEffect } from 'react'
import { AlertCircle, Mail, Loader2, CheckCircle2 } from 'lucide-react'
import { useAuthStore } from '../stores/useAuthStore'
import { emailVerificationApi } from '../services/emailVerificationApi'

export function EmailVerificationBanner() {
  const user = useAuthStore((state) => state.user)
  const [isLoading, setIsLoading] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Đếm ngược 60s cooldown
  useEffect(() => {
    if (countdown <= 0) return

    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)

    return () => clearInterval(timer)
  }, [countdown])

  // Tự tắt thông báo thành công sau 6s
  useEffect(() => {
    if (!successMessage) return
    const timer = setTimeout(() => setSuccessMessage(null), 6000)
    return () => clearTimeout(timer)
  }, [successMessage])

  // Không hiển thị nếu chưa đăng nhập hoặc đã xác minh email
  if (!user || user.isEmailVerified !== false) {
    return null
  }

  const handleResend = async () => {
    if (isLoading || countdown > 0) return

    setIsLoading(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    try {
      const res = await emailVerificationApi.resendVerification()
      setSuccessMessage(
        res.message ||
          'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.'
      )
      setCountdown(60) // Kích hoạt cooldown 60 giây
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể gửi lại email xác minh. Vui lòng thử lại sau.'

      if (msg.includes('quá nhiều lần') || msg.includes('429')) {
        setErrorMessage('Bạn đã yêu cầu gửi lại quá nhiều lần. Vui lòng thử lại sau.')
        setCountdown(60)
      } else {
        setErrorMessage(msg)
      }
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <section
      role="region"
      aria-label="Nhắc nhở xác minh email"
      className="email-verification-banner border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 transition-all duration-200"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="email-verification-banner__icon flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20">
            <Mail className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="email-verification-banner__message text-sm font-medium">
              Email của bạn chưa được xác minh. Hãy kiểm tra hộp thư để xác minh email.
            </p>
            {successMessage && (
              <p
                role="status"
                className="email-verification-banner__success mt-1 flex items-center gap-1.5 text-xs font-medium animate-fadeIn"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{successMessage}</span>
              </p>
            )}
            {errorMessage && (
              <p
                role="alert"
                className="email-verification-banner__error mt-1 flex items-center gap-1.5 text-xs font-medium animate-fadeIn"
              >
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{errorMessage}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={handleResend}
            disabled={isLoading || countdown > 0}
            className="email-verification-banner__button inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-600/30 px-3.5 py-1.5 text-xs font-semibold shadow-sm transition-all hover:bg-amber-600/50 disabled:cursor-not-allowed disabled:opacity-50 active:scale-95"
            aria-label="Gửi lại email xác minh"
          >
            {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>
              {countdown > 0
                ? `Gửi lại sau (${countdown}s)`
                : 'Gửi lại email xác minh'}
            </span>
          </button>
        </div>
      </div>
    </section>
  )
}
