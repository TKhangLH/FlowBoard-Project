import type { MouseEventHandler, ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'

export interface SocialLoginButtonProps {
  /** Tiếp tục với Google */
  label?: string
  /** Xử lý khi bấm nút */
  onClick?: MouseEventHandler<HTMLButtonElement>
  disabled?: boolean
  isLoading?: boolean
  icon?: ReactNode
}

function GoogleIcon() {
  return (
    <svg
      className="h-5 w-5 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.71-4.95H1.28v3.09A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.3A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.3V6.61H1.28A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.28 6.61l4.01 3.09C6.23 6.86 8.88 4.75 12 4.75z"
      />
    </svg>
  )
}

export function SocialLoginButton({
  label = 'Tiếp tục với Google',
  onClick,
  disabled = false,
  isLoading = false,
  icon,
}: SocialLoginButtonProps) {
  const isDisabled = disabled || isLoading

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isDisabled}
      aria-busy={isLoading}
      aria-label={isLoading ? `${label} (đang xử lý)` : label}
      className="inline-flex w-full items-center justify-center gap-3 rounded-lg border border-gray-700 bg-gray-800/60 px-4 py-2.5 text-sm font-medium text-gray-100 transition-colors hover:border-gray-500 hover:bg-gray-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-gray-700 disabled:hover:bg-gray-800/60"
    >
      {isLoading ? (
        <LoaderCircle
          className="h-5 w-5 shrink-0 animate-spin"
          aria-hidden="true"
        />
      ) : (
        (icon ?? <GoogleIcon />)
      )}
      <span>{isLoading ? 'Đang xử lý...' : label}</span>
    </button>
  )
}

export default SocialLoginButton
