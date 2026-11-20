import React, { useState, useEffect, useMemo, useRef } from 'react'
import { CheckCircle2, AlertTriangle, Loader2, ArrowRight, Mail, Home } from 'lucide-react'
import { useAuthStore } from '../stores/useAuthStore'
import { emailVerificationApi } from '../services/emailVerificationApi'

interface VerifyEmailPageProps {
  onNavigateHome?: () => void
}

export function VerifyEmailPage({ onNavigateHome }: VerifyEmailPageProps) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const token = useMemo(() => new URLSearchParams(window.location.search).get('token'), [])
  const verificationRequestRef = useRef<{
    token: string
    request: ReturnType<typeof emailVerificationApi.verifyEmail>
  } | null>(null)
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(() =>
    !token || !token.trim() ? 'error' : 'loading'
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    !token || !token.trim() ? 'Không tìm thấy mã xác minh hợp lệ.' : null
  )

  // State cho form gửi lại mã xác minh khi gặp lỗi
  const [resendEmail, setResendEmail] = useState('')
  const [isResending, setIsResending] = useState(false)
  const [resendSuccess, setResendSuccess] = useState<string | null>(null)
  const [resendError, setResendError] = useState<string | null>(null)

  useEffect(() => {
    if (!token || !token.trim()) return

    let isMounted = true
    let verificationRequest = verificationRequestRef.current
    if (!verificationRequest || verificationRequest.token !== token) {
      verificationRequest = {
        token,
        request: emailVerificationApi.verifyEmail(token),
      }
      verificationRequestRef.current = verificationRequest
    }

    verificationRequest.request
      .then(() => {
        if (!isMounted) return
        setStatus('success')
        // Cập nhật trạng thái người dùng trong store nếu đang đăng nhập
        useAuthStore.setState((state) => ({
          user: state.user ? { ...state.user, isEmailVerified: true } : null,
        }))
      })
      .catch((err) => {
        if (!isMounted) return
        setStatus('error')
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Token xác minh email không hợp lệ hoặc đã hết hạn.'
        )
      })

    return () => {
      isMounted = false
    }
  }, [token])

  const handleNavigate = () => {
    if (onNavigateHome) {
      onNavigateHome()
    } else {
      window.history.pushState(null, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }

  const handleResendFromError = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!resendEmail.trim()) {
      setResendError('Vui lòng nhập địa chỉ email của bạn.')
      return
    }

    setIsResending(true)
    setResendError(null)
    setResendSuccess(null)

    try {
      const res = await emailVerificationApi.resendVerification(resendEmail.trim())
      setResendSuccess(
        res.message ||
          'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.'
      )
    } catch (err) {
      setResendError(
        err instanceof Error
          ? err.message
          : 'Gửi lại email thất bại. Vui lòng thử lại sau.'
      )
    } finally {
      setIsResending(false)
    }
  }

  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center p-4 sm:p-6"
      style={{ backgroundColor: 'var(--clr-bg)', color: 'var(--clr-text)' }}
    >
      <div className="w-full max-w-md rounded-2xl border border-gray-800 bg-[#121824] p-8 shadow-2xl transition-all">
        {/* TRẠNG THÁI 1: ĐANG XÁC MINH (LOADING) */}
        {status === 'loading' && (
          <div className="flex flex-col items-center text-center py-6">
            <div className="relative mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400">
              <Mail className="h-8 w-8" aria-hidden="true" />
              <Loader2 className="absolute -top-1 -right-1 h-6 w-6 animate-spin text-indigo-500" />
            </div>
            <h1 className="text-xl font-bold text-gray-100">Đang xác minh email</h1>
            <p className="mt-2 text-sm text-gray-400 leading-relaxed">
              Đang xác minh địa chỉ email của bạn, vui lòng đợi trong giây lát...
            </p>
          </div>
        )}

        {/* TRẠNG THÁI 2: THÀNH CÔNG (SUCCESS) */}
        {status === 'success' && (
          <div className="flex flex-col items-center text-center py-4 animate-fadeIn">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shadow-lg shadow-emerald-500/10">
              <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-gray-100">Xác minh email thành công!</h1>
            <p className="mt-2 text-sm text-gray-300 leading-relaxed">
              Tài khoản của bạn đã được kích hoạt đầy đủ tính năng trên FlowBoard.
            </p>

            <button
              type="button"
              onClick={handleNavigate}
              className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition-all hover:bg-indigo-500 active:scale-95"
            >
              <span>{isAuthenticated ? 'Vào bảng làm việc' : 'Đăng nhập ngay'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* TRẠNG THÁI 3: THẤT BẠI / HẾT HẠN (ERROR) */}
        {status === 'error' && (
          <div className="flex flex-col items-center text-center py-4 animate-fadeIn">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400 shadow-lg shadow-red-500/10">
              <AlertTriangle className="h-9 w-9" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold text-gray-100">Xác minh email không thành công</h1>
            <p className="mt-2 text-sm text-red-300 leading-relaxed font-medium" role="alert">
              {errorMessage || 'Token xác minh email không hợp lệ hoặc đã hết hạn.'}
            </p>

            {/* Form gửi lại link xác minh mới */}
            <div className="mt-6 w-full rounded-xl border border-gray-800 bg-[#0d131f] p-4 text-left">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-2">
                Yêu cầu gửi lại liên kết mới
              </h2>

              {resendSuccess && (
                <p className="mb-3 rounded-lg border border-emerald-500/30 bg-emerald-950/40 p-2.5 text-xs text-emerald-300">
                  {resendSuccess}
                </p>
              )}
              {resendError && (
                <p className="mb-3 rounded-lg border border-red-500/30 bg-red-950/40 p-2.5 text-xs text-red-300">
                  {resendError}
                </p>
              )}

              <form onSubmit={handleResendFromError} className="space-y-3">
                <input
                  type="email"
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                  placeholder="Nhập email của bạn"
                  className="w-full rounded-xl border border-gray-700 bg-gray-950 py-2 px-3 text-xs text-gray-100 placeholder-gray-500 transition-colors focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isResending}
                  className="w-full rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
                >
                  {isResending ? 'Đang gửi...' : 'Gửi lại liên kết mới'}
                </button>
              </form>
            </div>

            <button
              type="button"
              onClick={handleNavigate}
              className="mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-gray-400 hover:text-gray-200 transition-colors"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Quay lại trang chủ</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
