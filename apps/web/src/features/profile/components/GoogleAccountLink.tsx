import { useEffect, useRef, useState } from 'react'
import { ApiError, apiRequest } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { GoogleIdentityButton } from '../../auth/components/GoogleIdentityButton'
import { GoogleIcon } from '../../auth/components/SocialLoginButton'
import { getApiAuthOptions, useAuthStore } from '../../auth/stores/useAuthStore'

type GoogleLinkStatus = { linked: false } | { linked: true; email: string; canUnlink: boolean }

const linkPath = '/api/auth/google/link'

export function GoogleAccountLink({ onSuccess }: { onSuccess: (message: string) => void }) {
  const userId = useAuthStore(state => state.user?.id)
  const [status, setStatus] = useState<GoogleLinkStatus | null>(null)
  const [pending, setPending] = useState<'link' | 'unlink' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  useEffect(() => {
    if (!userId || isMockMode()) return
    const controller = new AbortController()
    void apiRequest<{ data: GoogleLinkStatus }>(linkPath, { signal: controller.signal }, getApiAuthOptions())
      .then(({ data }) => {
        if (!controller.signal.aborted) setStatus(data)
      })
      .catch(error => {
        if (controller.signal.aborted || (error instanceof ApiError && error.status === 404)) return
        setError('Không thể tải trạng thái liên kết Google. Hãy thử tải lại trang.')
      })
    return () => controller.abort()
  }, [userId])

  async function updateLink(action: 'link' | 'unlink', credential?: string) {
    const auth = getApiAuthOptions()
    if (!auth.accessToken || submitting.current) return
    submitting.current = true
    setPending(action)
    setError(null)
    try {
      const request = action === 'link' ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      } : { method: 'DELETE' }
      const { data } = await apiRequest<{ data: GoogleLinkStatus }>(linkPath, request, auth)
      setStatus(data)
      onSuccess(action === 'link' ? 'Đã liên kết tài khoản Google.' : 'Đã hủy liên kết tài khoản Google.')
    } catch (error) {
      const fallback = action === 'link' ? 'Không thể liên kết Google.' : 'Không thể hủy liên kết Google.'
      setError(error instanceof ApiError ? error.message : `${fallback} Vui lòng thử lại.`)
    } finally {
      submitting.current = false
      setPending(null)
    }
  }

  if (!status && !error) return null

  return (
    <section
      aria-label="Tài khoản Google"
      className="profile-page__panel rounded-2xl border border-gray-800 bg-[#121824] p-6 shadow-xl"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gray-700 bg-white">
            <GoogleIcon />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-base font-semibold" style={{ color: 'var(--clr-text)' }}>
                {status?.linked ? 'Đã liên kết với Google' : 'Liên kết tài khoản Google'}
              </h3>
              {status?.linked && (
                <span className="rounded-full bg-green-500/15 px-2.5 py-0.5 text-xs font-medium" style={{ color: 'var(--clr-success)' }}>
                  Đã kết nối
                </span>
              )}
            </div>
            {status?.linked && (
              <p className="mt-1 break-all text-sm" style={{ color: 'var(--clr-text-muted)' }}>{status.email}</p>
            )}
          </div>
        </div>
        {status?.linked && status.canUnlink && (
          <button
            type="button"
            disabled={pending !== null}
            onClick={() => { void updateLink('unlink') }}
            className="shrink-0 self-start rounded-lg border border-red-500/35 px-3 py-2 text-sm font-medium text-red-500 transition-colors hover:bg-red-500/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 disabled:opacity-60 dark:text-red-300 sm:self-auto"
          >
            {pending === 'unlink' ? 'Đang hủy liên kết...' : 'Hủy liên kết'}
          </button>
        )}
      </div>
      {status?.linked && !status.canUnlink && (
        <p className="mt-3 text-sm" style={{ color: 'var(--clr-text-muted)' }}>
          Bạn cần có mật khẩu FlowBoard để hủy liên kết Google.
        </p>
      )}
      {status && !status.linked && (
        <div className="mt-4">
          <GoogleIdentityButton
            onCredential={credential => { void updateLink('link', credential) }}
            disabled={pending !== null}
            unavailable={<p className="text-sm" style={{ color: 'var(--clr-text-muted)' }}>Tạm thời chưa thể liên kết Google.</p>}
          />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-500 dark:text-red-300">{error}</p>}
    </section>
  )
}
