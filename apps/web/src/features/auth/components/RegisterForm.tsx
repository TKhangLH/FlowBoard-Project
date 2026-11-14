import { useId, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { CircleAlert, Eye, EyeOff, LoaderCircle, LogIn } from 'lucide-react'
import { registerSchema } from '../schemas/registerSchema'
import { useAuthStore } from '../stores/useAuthStore'
import { AUTH_ERROR_CODES } from '../constants/auth.constants'

type FieldName = 'fullName' | 'email' | 'password' | 'confirmPassword'
type FieldErrors = Partial<Record<FieldName, string>>

export interface RegisterFormProps {
  onRegisterSuccess?: () => void
  onSwitchToLogin: (prefilledEmail?: string) => void
  onFeedbackReset?: () => void
}

export function RegisterForm({ onRegisterSuccess, onSwitchToLogin, onFeedbackReset }: RegisterFormProps) {
  const register = useAuthStore((state) => state.register)
  const isLoading = useAuthStore((state) => state.isLoading)
  const errorMessage = useAuthStore((state) => state.errorMessage)
  const errorCode = useAuthStore((state) => state.errorCode)
  const clearError = useAuthStore((state) => state.clearError)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  const fullNameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const confirmPasswordRef = useRef<HTMLInputElement>(null)
  const isSubmittingRef = useRef(false)

  const baseId = useId()
  const fullNameId = `${baseId}-fullName`
  const fullNameErrorId = `${baseId}-fullName-error`
  const emailId = `${baseId}-email`
  const emailErrorId = `${baseId}-email-error`
  const passwordId = `${baseId}-password`
  const passwordErrorId = `${baseId}-password-error`
  const confirmPasswordId = `${baseId}-confirmPassword`
  const confirmPasswordErrorId = `${baseId}-confirmPassword-error`

  const isDuplicateEmail = errorCode === AUTH_ERROR_CODES.EMAIL_ALREADY_EXISTS

  const resetFeedback = (field: FieldName) => {
    onFeedbackReset?.()
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }))
    if (errorMessage) clearError()
  }

  const handleFullNameChange = (event: ChangeEvent<HTMLInputElement>) => {
    setFullName(event.target.value)
    resetFeedback('fullName')
  }

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) => {
    setEmail(event.target.value)
    resetFeedback('email')
  }

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPassword(event.target.value)
    resetFeedback('password')
  }

  const handleConfirmPasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setConfirmPassword(event.target.value)
    resetFeedback('confirmPassword')
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isLoading || isSubmittingRef.current) return

    onFeedbackReset?.()

    const result = registerSchema.safeParse({ fullName, email, password, confirmPassword })
    if (!result.success) {
      const errors: FieldErrors = {}
      for (const issue of result.error.issues) {
        const field = issue.path[0] as FieldName
        if (!errors[field]) {
          errors[field] = issue.message
        }
      }
      setFieldErrors(errors)
      if (errorMessage) clearError()

      if (errors.fullName) fullNameRef.current?.focus()
      else if (errors.email) emailRef.current?.focus()
      else if (errors.password) passwordRef.current?.focus()
      else if (errors.confirmPassword) confirmPasswordRef.current?.focus()
      return
    }

    setFieldErrors({})
    isSubmittingRef.current = true
    try {
      const succeeded = await register(result.data)
      if (succeeded) onRegisterSuccess?.()
    } finally {
      isSubmittingRef.current = false
    }
  }

  const inputBase = {
    backgroundColor: 'var(--clr-surface-input)',
    color: 'var(--clr-text)',
  } as const

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {/* Thông báo lỗi khi Email đã tồn tại (409 Conflict) */}
      {isDuplicateEmail && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 text-sm text-amber-200"
        >
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div className="space-y-2">
              <p>{errorMessage}</p>
              <button
                type="button"
                onClick={() => onSwitchToLogin(email.trim().toLowerCase())}
                className="inline-flex items-center gap-1.5 font-semibold text-amber-300 underline hover:text-amber-100"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Đăng nhập với email này
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lỗi hệ thống khác không phải 409 duplicate email */}
      {!isDuplicateEmail && errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 p-3 text-sm text-rose-200"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Tên đầy đủ */}
      <div>
        <label htmlFor={fullNameId} className="block text-sm font-medium" style={{ color: 'var(--clr-text)' }}>
          Tên đầy đủ
        </label>
        <input
          ref={fullNameRef}
          id={fullNameId}
          type="text"
          value={fullName}
          onChange={handleFullNameChange}
          placeholder="Nguyễn Văn A"
          autoComplete="name"
          aria-invalid={Boolean(fieldErrors.fullName)}
          aria-describedby={fieldErrors.fullName ? fullNameErrorId : undefined}
          className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm transition focus:outline-none focus:ring-2 focus:ring-indigo-500"
          style={{
            ...inputBase,
            borderColor: fieldErrors.fullName ? 'var(--clr-danger)' : 'var(--clr-border)',
          }}
        />
        {fieldErrors.fullName && (
          <p id={fullNameErrorId} className="mt-1 text-xs text-rose-400">
            {fieldErrors.fullName}
          </p>
        )}
      </div>

      {/* Email */}
      <div>
        <label htmlFor={emailId} className="block text-sm font-medium" style={{ color: 'var(--clr-text)' }}>
          Email
        </label>
        <input
          ref={emailRef}
          id={emailId}
          type="email"
          value={email}
          onChange={handleEmailChange}
          placeholder="nguyenvana@example.com"
          autoComplete="email"
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? emailErrorId : undefined}
          className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm transition focus:outline-none focus:ring-2 focus:ring-indigo-500"
          style={{
            ...inputBase,
            borderColor: fieldErrors.email ? 'var(--clr-danger)' : 'var(--clr-border)',
          }}
        />
        {fieldErrors.email && (
          <p id={emailErrorId} className="mt-1 text-xs text-rose-400">
            {fieldErrors.email}
          </p>
        )}
      </div>

      {/* Mật khẩu */}
      <div>
        <label htmlFor={passwordId} className="block text-sm font-medium" style={{ color: 'var(--clr-text)' }}>
          Mật khẩu
        </label>
        <div className="relative mt-1">
          <input
            ref={passwordRef}
            id={passwordId}
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={handlePasswordChange}
            placeholder="••••••••"
            autoComplete="new-password"
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? passwordErrorId : undefined}
            className="block w-full rounded-lg border px-3 py-2 pr-10 text-sm transition focus:outline-none focus:ring-2 focus:ring-indigo-500"
            style={{
              ...inputBase,
              borderColor: fieldErrors.password ? 'var(--clr-danger)' : 'var(--clr-border)',
            }}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {fieldErrors.password && (
          <p id={passwordErrorId} className="mt-1 text-xs text-rose-400">
            {fieldErrors.password}
          </p>
        )}
      </div>

      {/* Xác nhận mật khẩu */}
      <div>
        <label htmlFor={confirmPasswordId} className="block text-sm font-medium" style={{ color: 'var(--clr-text)' }}>
          Xác nhận mật khẩu
        </label>
        <div className="relative mt-1">
          <input
            ref={confirmPasswordRef}
            id={confirmPasswordId}
            type={showConfirmPassword ? 'text' : 'password'}
            value={confirmPassword}
            onChange={handleConfirmPasswordChange}
            placeholder="••••••••"
            autoComplete="new-password"
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={fieldErrors.confirmPassword ? confirmPasswordErrorId : undefined}
            className="block w-full rounded-lg border px-3 py-2 pr-10 text-sm transition focus:outline-none focus:ring-2 focus:ring-indigo-500"
            style={{
              ...inputBase,
              borderColor: fieldErrors.confirmPassword ? 'var(--clr-danger)' : 'var(--clr-border)',
            }}
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
            aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200"
          >
            {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {fieldErrors.confirmPassword && (
          <p id={confirmPasswordErrorId} className="mt-1 text-xs text-rose-400">
            {fieldErrors.confirmPassword}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={isLoading}
        className="mt-2 w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isLoading ? (
          <span className="flex items-center justify-center gap-2">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            Đang tạo tài khoản...
          </span>
        ) : (
          'Đăng ký'
        )}
      </button>
    </form>
  )
}
