import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { BrandLogo, ThemeToggle } from '../../../shared'
import { forgotPasswordSchema, resetPasswordSchema } from '../schemas/passwordRecoverySchema'
import {
  INVALID_RESET_LINK_MESSAGE, RECOVERY_SENT_MESSAGE, RESET_SUCCESS_MESSAGE, isInvalidResetLink,
  recoveryErrorMessage, requestPasswordReset, resetPassword,
} from '../services/passwordRecovery'
import { useAuthStore } from '../stores/useAuthStore'
import './PasswordRecoveryPage.css'

type Field = 'email' | 'password' | 'confirmPassword'
type Errors = Partial<Record<Field, string>>

export function PasswordRecoveryPage({ mode, onResetSuccess }: { mode: 'forgot' | 'reset'; onResetSuccess?: () => void }) {
  const isReset = mode === 'reset'
  const id = useId()
  // Keep the reset token in this mounted page only; remove it from the URL.
  const [token, setToken] = useState(() => isReset
    ? new URLSearchParams(window.location.search).get('token') ?? '' : '')
  const [values, setValues] = useState({ email: '', password: '', confirmPassword: '' })
  const [errors, setErrors] = useState<Errors>({})
  const [feedback, setFeedback] = useState('')
  const [done, setDone] = useState(false)
  const [invalidLink, setInvalidLink] = useState(isReset && !token.trim())
  const [pending, setPending] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const submitting = useRef(false)
  const request = useRef<AbortController | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isReset) {
      const url = new URL(window.location.href)
      url.searchParams.delete('token')
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    }
    return () => { request.current?.abort() }
  }, [isReset])

  useEffect(() => {
    if (done || invalidLink) resultRef.current?.focus()
  }, [done, invalidLink])

  const update = (field: Field, value: string) => {
    setValues(previous => ({ ...previous, [field]: value }))
    setErrors(previous => ({ ...previous, [field]: undefined }))
    setFeedback('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting.current || done || invalidLink) return
    const parsed = isReset ? resetPasswordSchema.safeParse(values) : forgotPasswordSchema.safeParse(values)
    setFeedback('')
    if (!parsed.success) {
      const next: Errors = {}
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Field
        if (['email', 'password', 'confirmPassword'].includes(field) && !next[field]) next[field] = issue.message
      }
      setErrors(next)
      const first = (['email', 'password', 'confirmPassword'] as const).find(field => next[field])
      if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus()
      return
    }
    setErrors({})
    submitting.current = true
    setPending(true)
    const controller = new AbortController()
    request.current = controller
    try {
      if (isReset) {
        await resetPassword(token, values.password, values.confirmPassword, controller.signal)
        if (controller.signal.aborted) return
        setToken('')
        setValues({ email: '', password: '', confirmPassword: '' })
        // BE must revoke sessions; clear this browser's cached session as well.
        useAuthStore.setState({ user: null, token: null, isAuthenticated: false, errorMessage: null, errorCode: null })
      } else {
        await requestPasswordReset(forgotPasswordSchema.parse(values).email, controller.signal)
        if (controller.signal.aborted) return
      }
      setDone(true)
      if (isReset) onResetSuccess?.()
    } catch (error) {
      if (controller.signal.aborted) return
      if (isReset && isInvalidResetLink(error)) {
        setToken('')
        setValues({ email: '', password: '', confirmPassword: '' })
        setInvalidLink(true)
      } else setFeedback(recoveryErrorMessage(error))
    } finally {
      submitting.current = false
      if (!controller.signal.aborted) setPending(false)
    }
  }

  const input = (field: Field, label: string) => (
    <div className="password-recovery__field" key={field}>
      <label htmlFor={`${id}-${field}`}>{label}</label>
      <input id={`${id}-${field}`} name={field}
        type={field === 'email' ? 'email' : showPassword ? 'text' : 'password'}
        autoComplete={field === 'email' ? 'email' : 'new-password'}
        maxLength={field === 'email' ? 254 : 1024}
        value={values[field]} readOnly={pending} required
        onChange={event => update(field, event.target.value)}
        aria-invalid={Boolean(errors[field])}
        aria-describedby={[errors[field] ? `${id}-${field}-error` : '', field !== 'email' ? `${id}-policy` : ''].filter(Boolean).join(' ') || undefined} />
      {errors[field] && <p className="password-recovery__error" id={`${id}-${field}-error`}>{errors[field]}</p>}
    </div>
  )

  return (
    <main className="password-recovery">
      <BrandLogo size="sm" className="absolute left-4 top-4 sm:left-6 sm:top-6" />
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6"><ThemeToggle /></div>
      <section className="password-recovery__panel" aria-labelledby={`${id}-title`}>
        <h1 id={`${id}-title`}>{isReset ? 'Đặt lại mật khẩu' : 'Quên mật khẩu'}</h1>
        {invalidLink ? (
          <div ref={resultRef} tabIndex={-1} role="alert">
            <p>{INVALID_RESET_LINK_MESSAGE}</p>
            <p>Liên kết có thể đã hết hạn hoặc đã được sử dụng. Vui lòng yêu cầu liên kết mới.</p>
            <a className="password-recovery__primary" href="/forgot-password">Yêu cầu liên kết mới</a>
          </div>
        ) : done ? (
          <div ref={resultRef} tabIndex={-1} role="status">
            <p>{isReset ? RESET_SUCCESS_MESSAGE : RECOVERY_SENT_MESSAGE}</p>
          </div>
        ) : (
          <>
            <p>{isReset ? 'Chọn mật khẩu mới cho tài khoản của bạn.' : 'Nhập email để nhận liên kết đặt lại mật khẩu.'}</p>
            <form ref={form} onSubmit={submit} noValidate aria-label={isReset ? 'Đặt lại mật khẩu' : 'Quên mật khẩu'} aria-busy={pending}>
              {isReset ? (
                <>
                  <p id={`${id}-policy`} className="password-recovery__policy">Ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.</p>
                  {input('password', 'Mật khẩu mới')}
                  {input('confirmPassword', 'Xác nhận mật khẩu mới')}
                  <label className="password-recovery__toggle">
                    <input type="checkbox" checked={showPassword} disabled={pending} onChange={event => setShowPassword(event.target.checked)} />
                    Hiện mật khẩu
                  </label>
                </>
              ) : input('email', 'Email')}
              {feedback && <p role="alert" className="password-recovery__error">{feedback}</p>}
              <button className="password-recovery__primary" type="submit" disabled={pending}>
                {pending ? 'Đang gửi...' : isReset ? 'Đặt lại mật khẩu' : 'Gửi liên kết đặt lại mật khẩu'}
              </button>
            </form>
          </>
        )}
        <a className="password-recovery__back" href="/login">Quay lại đăng nhập</a>
      </section>
    </main>
  )
}
