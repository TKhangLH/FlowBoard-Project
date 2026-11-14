import { useId, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { CircleAlert, CircleCheck, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { loginSchema } from '../schemas/loginSchema'
import { useAuthStore } from '../stores/useAuthStore'
import { AUTH_ERROR_CODES, AUTH_MESSAGES } from '../constants/auth.constants'

type FieldName = 'email' | 'password'
type FieldErrors = Partial<Record<FieldName, string>>

export interface LoginFormProps {
  /** thông báo thành công của đăng nhập bằng email v*/
  showSuccess: boolean
  /** Gọi khi login trả về true. */
  onLoginSuccess: () => void
  /** Gọi khi người dùng chỉnh dữ liệu hoặc bắt đầu lần submit mới để xóa thông báo thành công cũ. */
  onFeedbackReset: () => void
  /** Email khởi tạo nếu chuyển từ form đăng ký sang */
  initialEmail?: string
}

export function LoginForm({ showSuccess, onLoginSuccess, onFeedbackReset, initialEmail }: LoginFormProps) {
  const login = useAuthStore((state) => state.login)
  const isLoading = useAuthStore((state) => state.isLoading)
  const errorMessage = useAuthStore((state) => state.errorMessage)
  const errorCode = useAuthStore((state) => state.errorCode)
  const clearError = useAuthStore((state) => state.clearError)

  const [email, setEmail] = useState(initialEmail ?? '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  // Chặn gửi lặp ngay trong cùng một tick, trước khi isLoading kịp cập nhật.
  const isSubmittingRef = useRef(false)

  const baseId = useId()
  const emailId = `${baseId}-email`
  const emailErrorId = `${baseId}-email-error`
  const passwordId = `${baseId}-password`
  const passwordErrorId = `${baseId}-password-error`
  const forgotNoteId = `${baseId}-forgot-note`
  const resendNoteId = `${baseId}-resend-note`

  const isUnverifiedError = errorCode === AUTH_ERROR_CODES.UNVERIFIED_ACCOUNT

  const resetFeedback = (field: FieldName) => {
    onFeedbackReset()
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }))
    if (errorMessage) clearError()
  }

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) => {
    setEmail(event.target.value)
    resetFeedback('email')
  }

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPassword(event.target.value)
    resetFeedback('password')
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isLoading || isSubmittingRef.current) return

    onFeedbackReset()

    const result = loginSchema.safeParse({ email, password })
    if (!result.success) {
      const errors: FieldErrors = {}
      for (const issue of result.error.issues) {
        const field = issue.path[0]
        if ((field === 'email' || field === 'password') && !errors[field]) {
          errors[field] = issue.message
        }
      }
      setFieldErrors(errors)
      if (errorMessage) clearError()
      if (errors.email) emailRef.current?.focus()
      else if (errors.password) passwordRef.current?.focus()
      return
    }

    setFieldErrors({})
    isSubmittingRef.current = true
    try {
      const succeeded = await login(result.data)
      if (succeeded) onLoginSuccess()
    } finally {
      isSubmittingRef.current = false
    }
  }

  const inputBase = {
    backgroundColor: 'var(--clr-surface-input)',
    color: 'var(--clr-text)',
  } as const

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5" aria-label="Đăng nhập">
      {/* Email */}
      <div>
        <label
          htmlFor={emailId}
          className="mb-1.5 block text-sm font-medium"
          style={{ color: 'var(--clr-text-secondary)' }}
        >
          Email
        </label>
        <input
          ref={emailRef}
          id={emailId}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="ban@example.com"
          value={email}
          onChange={handleEmailChange}
          readOnly={isLoading}
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? emailErrorId : undefined}
          className="block w-full rounded-lg border px-3 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 read-only:opacity-70 placeholder:opacity-60"
          style={{
            ...inputBase,
            borderColor: fieldErrors.email ? '#ef4444' : 'var(--clr-border-input)',
          }}
        />
        {fieldErrors.email && (
          <p id={emailErrorId} className="mt-1.5 text-xs text-red-400">
            {fieldErrors.email}
          </p>
        )}
      </div>

      {/* Mật khẩu */}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <label
            htmlFor={passwordId}
            className="block text-sm font-medium"
            style={{ color: 'var(--clr-text-secondary)' }}
          >
            Mật khẩu
          </label>
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              disabled
              aria-describedby={forgotNoteId}
              className="cursor-not-allowed"
              style={{ color: 'var(--clr-text-faint)' }}
            >
              Quên mật khẩu?
            </button>
            <span
              id={forgotNoteId}
              className="rounded px-1.5 py-0.5"
              style={{
                backgroundColor: 'var(--clr-surface-badge)',
                color: 'var(--clr-text-muted)',
              }}
            >
              Sắp có
            </span>
          </div>
        </div>
        <div className="relative">
          <input
            ref={passwordRef}
            id={passwordId}
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Nhập mật khẩu"
            value={password}
            onChange={handlePasswordChange}
            readOnly={isLoading}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? passwordErrorId : undefined}
            className="block w-full rounded-lg border px-3 py-2.5 pr-11 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 read-only:opacity-70 placeholder:opacity-60"
            style={{
              ...inputBase,
              borderColor: fieldErrors.password ? '#ef4444' : 'var(--clr-border-input)',
            }}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            aria-pressed={showPassword}
            aria-controls={passwordId}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-400"
            style={{ color: 'var(--clr-text-muted)' }}
          >
            {showPassword ? (
              <Eye className="h-5 w-5" aria-hidden="true" />
            ) : (
              <EyeOff className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
        {fieldErrors.password && (
          <p id={passwordErrorId} className="mt-1.5 text-xs text-red-400">
            {fieldErrors.password}
          </p>
        )}
      </div>

      {/* Lỗi đăng nhập từ store */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2.5 text-sm text-red-300"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isUnverifiedError && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            disabled
            aria-describedby={resendNoteId}
            className="cursor-not-allowed rounded-lg border px-3 py-1.5"
            style={{
              borderColor: 'var(--clr-border-input)',
              color: 'var(--clr-text-faint)',
            }}
          >
            Gửi lại email xác minh
          </button>
          <span id={resendNoteId} className="text-xs" style={{ color: 'var(--clr-text-muted)' }}>
            Chức năng đang được phát triển
          </span>
        </div>
      )}

      {/* Thông báo thành công */}
      {showSuccess && !errorMessage && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2.5 text-sm text-emerald-200"
        >
          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{AUTH_MESSAGES.LOGIN_SUCCESS}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={isLoading}
        aria-busy={isLoading}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-indigo-500"
      >
        {isLoading && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{isLoading ? 'Đang đăng nhập...' : 'Đăng nhập'}</span>
      </button>
    </form>
  )
}

export default LoginForm
