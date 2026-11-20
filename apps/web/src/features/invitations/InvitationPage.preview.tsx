import { createRoot } from 'react-dom/client'
import { ApiError } from '../../api'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi, type AcceptedInvitation } from './invitationApi'
import { InvitationPage } from './InvitationPage'
import '../../index.css'

const previewRoot = document.querySelector('[data-invitation-accept-preview]')
if (previewRoot) {
  const mode = new URLSearchParams(location.search).get('state') ?? 'login'
  const authenticated = mode === 'accepting' || mode === 'wrong-account'
  useAuthStore.persist.setOptions({ storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } })
  const signIn = async () => {
    useAuthStore.setState({ user: { id: '11111111-1111-4111-8111-111111111111', name: 'Người dùng mẫu', email: 'member@example.invalid' },
      token: 'synthetic-preview-only', isAuthenticated: true, isLoading: false, errorMessage: null })
    return true
  }
  useAuthStore.setState({
    user: authenticated ? { id: '11111111-1111-4111-8111-111111111111', name: 'Người dùng mẫu', email: 'member@example.invalid' } : null,
    token: authenticated ? 'synthetic-preview-only' : null, isAuthenticated: authenticated,
    isLoading: mode === 'disabled', errorCode: null,
    errorMessage: mode === 'login-error' ? 'Email hoặc mật khẩu không đúng. Vui lòng thử lại.' : null,
    login: signIn, register: signIn, loginWithGoogle: signIn,
  })
  invitationApi.preview = async () => {
    if (mode === 'loading') return new Promise(() => {})
    if (mode === 'terminal') throw new ApiError('Liên kết mời không hợp lệ hoặc đã hết hạn.', 410)
    if (mode === 'error') throw new ApiError('Không thể kết nối máy chủ. Vui lòng thử lại.', 503)
    return { scopeType: mode === 'board' ? 'board' : 'workspace',
      name: mode === 'long-name' ? 'Không gian làm việc với tên dự án rất dài để kiểm tra hiển thị trên điện thoại' : 'Workspace minh họa',
      role: mode === 'board' ? 'Observer' : 'MEMBER', expiresAt: '2030-01-01T00:00:00.000Z', requiresAuth: true }
  }
  invitationApi.accept = async () => {
    if (mode === 'wrong-account') throw new ApiError('Tài khoản này không khớp email được mời.', 403)
    return new Promise<AcceptedInvitation>(() => {})
  }
  const root = createRoot(previewRoot)
  root.render(<InvitationPage token={'a'.repeat(43)} invalid={false} onAccepted={() => {}} onCancel={() => {
    root.render(<p>Đã đóng bản xem trước lời mời.</p>)
  }} />)
  if (mode === 'register') {
    const observer = new MutationObserver(() => {
      const register = [...previewRoot.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'Đăng ký')
      if (!register) return
      observer.disconnect()
      register.click()
    })
    observer.observe(previewRoot, { childList: true, subtree: true })
  }
}
