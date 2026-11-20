import { useAuthStore, LoginPage, PasswordRecoveryPage, VerifyEmailPage } from './features/auth'
import { WorkspacePage } from './features/workspaces'
import { BoardLayoutPreview } from './features/boards'
import { ProfilePage } from './features/profile'
import { isMockMode } from './dataMode'
import { useState, useEffect } from 'react'

const showBoardPreview =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'boards'

function App() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const [passwordResetComplete, setPasswordResetComplete] = useState(false)
  const [locationPath, setLocationPath] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') : ''
  )

  useEffect(() => {
    const handlePopState = () => {
      setLocationPath(window.location.pathname.replace(/\/+$/, ''))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const handlePasswordReset = () => {
    window.history.replaceState(null, '', '/login')
    setLocationPath('/login')
    setPasswordResetComplete(true)
  }

  const navigateTo = (path: string) => {
    window.history.pushState(null, '', path)
    setLocationPath(path)
  }

  const path = locationPath
  const content = path === '/forgot-password'
    ? <PasswordRecoveryPage key="forgot" mode="forgot" />
    : path === '/reset-password'
      ? <PasswordRecoveryPage key="reset" mode="reset" onResetSuccess={handlePasswordReset} />
      : path === '/verify-email'
        ? <VerifyEmailPage />
      : path === '/profile'
        ? isAuthenticated
          ? <ProfilePage onBack={() => navigateTo('/')} />
          : <LoginPage passwordResetComplete={passwordResetComplete} />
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
