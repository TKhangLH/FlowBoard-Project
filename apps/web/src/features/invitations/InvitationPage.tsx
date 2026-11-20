import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CircleAlert, LoaderCircle, MailOpen, ShieldCheck } from 'lucide-react'
import { ApiError } from '../../api'
import { LoginPage } from '../auth/components/LoginPage'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi, invitationError, invitationSessionRevision, type AcceptedInvitation, type InvitationPreview } from './invitationApi'
import { clearInvitation } from './invitationNavigation'
import { BrandLogo, ThemeToggle } from '../../shared'
import './invitation-accept.css'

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

  const needsAuth = !!preview && !authenticated && !terminal
  return <div className="invitation-accept-page">
    <header className="invitation-accept-header"><BrandLogo size="sm" />{needsAuth && <ThemeToggle />}</header>
    <main className="invitation-accept-main">
      <div className={`invitation-accept-shell${needsAuth ? ' invitation-accept-shell--with-auth' : ''}`}>
      <section className="invitation-accept-summary" aria-label="Nhận lời mời">
        <div className="invitation-accept-title"><span className="invitation-accept-mark" aria-hidden="true"><MailOpen /></span><h1>Lời mời tham gia FlowBoard</h1></div>
        {preview && <dl className="invitation-accept-details">
        <div className="invitation-accept-destination"><dt>{preview.scopeType === 'board' ? 'Board' : 'Workspace'}:</dt><dd><strong>{preview.name}</strong></dd></div>
          <div className="invitation-accept-role"><dt>Vai trò</dt><dd><ShieldCheck aria-hidden="true" />{preview.role === 'Observer' ? 'Người quan sát' : 'Thành viên'}</dd></div>
        </dl>}
        {error ? <p role="alert" className="invitation-accept-feedback invitation-accept-feedback--error"><CircleAlert aria-hidden="true" /><span>{error}</span></p>
          : <p role="status" className={`invitation-accept-feedback${!preview || authenticated ? ' invitation-accept-feedback--loading' : ''}`}>
            {(!preview || authenticated) && <LoaderCircle aria-hidden="true" />}<span>{!preview ? 'Đang kiểm tra lời mời…' : authenticated ? 'Đang nhận lời mời…' : preview.alreadyAccepted ? 'Đăng nhập đúng tài khoản đã nhận lời mời để mở đích đến.' : 'Đăng nhập hoặc đăng ký để nhận lời mời.'}</span>
          </p>}
        {error && !terminal && <div className="invitation-accept-actions">
        <button type="button" className="invitation-accept-button" onClick={() => { setPreview(null); setError(''); setAcceptFailure(null); setAttempt(value => value + 1) }}>Thử lại</button>
        {authenticated && <button type="button" className="invitation-accept-button invitation-accept-button--secondary" onClick={() => {
        accepting.current = null; setError(''); setAcceptFailure(null)
        useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
        }}>Dùng tài khoản khác</button>}
        </div>}
        <button type="button" className="invitation-accept-back" onClick={() => { clearInvitation(); onCancel() }}><ArrowLeft aria-hidden="true" />Về trang chính</button>
      </section>
      {needsAuth && <LoginPage embedded />}
      </div>
    </main>
  </div>
}
