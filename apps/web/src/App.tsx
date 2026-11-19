import { useAuthStore, LoginPage, PasswordRecoveryPage, VerifyEmailPage } from './features/auth'
import { WorkspacePage } from './features/workspaces'
import { BoardLayoutPreview } from './features/boards'
import { isMockMode } from './dataMode'
import { useState } from 'react'

const showBoardPreview =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'boards'

function App() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const [passwordResetComplete, setPasswordResetComplete] = useState(false)
  const handlePasswordReset = () => {
    window.history.replaceState(null, '', '/login')
    setPasswordResetComplete(true)
  }
  const path = window.location.pathname.replace(/\/+$/, '')
  const content = path === '/forgot-password'
    ? <PasswordRecoveryPage key="forgot" mode="forgot" />
    : path === '/reset-password'
      ? <PasswordRecoveryPage key="reset" mode="reset" onResetSuccess={handlePasswordReset} />
      : path === '/verify-email'
        ? <VerifyEmailPage />
        : showBoardPreview
          ? <BoardLayoutPreview />
          : isAuthenticated
            ? <WorkspacePage />
            : <LoginPage passwordResetComplete={passwordResetComplete} />

  return (
    <>
      {isMockMode() && (
        <div
          role="status"
          title="Đăng nhập demo: demo@flowboard.local / demo123"
          className="pointer-events-none fixed bottom-3 right-3 z-[100] rounded-full border border-amber-400/40 bg-amber-950/90 px-3 py-1 text-xs font-semibold tracking-wide text-amber-200 shadow-lg"
        >
          MOCK DATA
        </div>
      )}
      {content}
    </>
  )
}

export default App
