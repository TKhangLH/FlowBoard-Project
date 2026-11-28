import { useRef, useState } from 'react'
import { ApiError, apiRequest } from '../../../api'
import { GoogleIdentityButton } from '../../auth/components/GoogleIdentityButton'
import { getApiAuthOptions } from '../../auth/stores/useAuthStore'

export function GoogleAccountLink({ onSuccess }: { onSuccess: (message: string) => void }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)

  async function link(credential: string) {
    const auth = getApiAuthOptions()
    if (!auth.accessToken || submitting.current) return
    submitting.current = true
    setPending(true)
    setError(null)
    try {
      await apiRequest('/api/auth/google/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      }, auth)
      onSuccess('Đã liên kết tài khoản Google.')
    } catch (error) {
      setError(error instanceof ApiError ? error.message : 'Không thể liên kết Google. Vui lòng thử lại.')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <>
      <GoogleIdentityButton heading="Liên kết tài khoản Google" onCredential={link} disabled={pending} />
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </>
  )
}
