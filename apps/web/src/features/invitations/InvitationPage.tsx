import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api'
import { LoginPage } from '../auth/components/LoginPage'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi, invitationError, invitationSessionRevision, type AcceptedInvitation, type InvitationPreview } from './invitationApi'
import { clearInvitation } from './invitationNavigation'
import './invitations.css'

export function InvitationPage({ token, invalid, onAccepted, onCancel }: { token: string; invalid: boolean;
  onAccepted: (accepted: AcceptedInvitation) => void; onCancel: () => void }) {
  const authenticated = useAuthStore(state => state.isAuthenticated)
  const user = useAuthStore(state => state.user)
  const accessToken = useAuthStore(state => state.token)
  const [preview, setPreview] = useState<InvitationPreview | null>(null)
  const [previewError, setError] = useState(invalid ? 'Liên kết mời không hợp lệ hoặc đã hết hạn.' : '')
  const [acceptFailure, setAcceptFailure] = useState<{ revision: number; message: string } | null>(null)
  const revision = invitationSessionRevision()
  const error = previewError || (acceptFailure?.revision === revision ? acceptFailure.message : '')
  const [terminal, setTerminal] = useState(invalid)
  const [attempt, setAttempt] = useState(0)
  const accepting = useRef<{ revision: number; promise: Promise<AcceptedInvitation> } | null>(null)
  useEffect(() => {
    if (invalid) { clearInvitation(); return }
    let active = true
    void invitationApi.preview(token).then(value => { if (active) setPreview(value) }).catch(err => {
      if (!active) return
      setError(invitationError(err))
      if (err instanceof ApiError && err.status === 410) { setTerminal(true); clearInvitation() }
    })
    return () => { active = false }
  }, [token, invalid, attempt])

  useEffect(() => {
    if (!preview || !authenticated || !accessToken || terminal || error) return
    let active = true
    // Reuse the same promise under StrictMode; email accepts are single-use.
    if (accepting.current?.revision !== revision) accepting.current = { revision, promise: invitationApi.accept(token) }
    void accepting.current.promise.then(value => {
      if (!active) return
      clearInvitation(); onAccepted(value)
    }).catch(err => {
      if (!active) return
      accepting.current = null
      setAcceptFailure({ revision, message: invitationError(err) })
      if (err instanceof ApiError && err.status === 410) { setTerminal(true); clearInvitation() }
    })
    return () => { active = false }
  }, [preview, authenticated, user, accessToken, terminal, error, token, onAccepted, revision])

  return <div className="invitation-page">
    <section className="invitation-content" aria-label="Nhận lời mời">
      <h1 className="text-xl font-semibold">Lời mời tham gia FlowBoard</h1>
      {preview && <p>{preview.scopeType === 'board' ? 'Board' : 'Workspace'}: <strong>{preview.name}</strong> · {preview.role}</p>}
      {error ? <p role="alert">{error}</p> : <p role="status">{!preview ? 'Đang kiểm tra lời mời…' : authenticated ? 'Đang nhận lời mời…' : 'Đăng nhập hoặc đăng ký để tự động nhận lời mời.'}</p>}
      {error && !terminal && <button onClick={() => { setPreview(null); setError(''); setAcceptFailure(null); setAttempt(value => value + 1) }}>Thử lại</button>}
      {authenticated && error && !terminal && <button onClick={() => {
        accepting.current = null; setError(''); setAcceptFailure(null)
        useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
      }}>Dùng tài khoản khác</button>}
      <button onClick={() => { clearInvitation(); onCancel() }}>Về trang chính</button>
    </section>
    {preview && !authenticated && !terminal && <LoginPage />}
  </div>
}
