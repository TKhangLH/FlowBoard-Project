import { useAuthStore, LoginPage, PasswordRecoveryPage, VerifyEmailPage } from './features/auth'
import { WorkspacePage } from './features/workspaces'
import { BoardLayoutPreview } from './features/boards'
import { ProfilePage } from './features/profile'
import { NotificationsPage } from './features/notifications'
import { isMockMode } from './dataMode'
import { useState, useEffect } from 'react'
import { InvitationPage } from './features/invitations/InvitationPage'
import { InvitationDestination } from './features/invitations/InvitationDestination'
import { captureInvitation, clearInvitation } from './features/invitations/invitationNavigation'
import type { AcceptedInvitation } from './features/invitations/invitationApi'
import { useWorkspaceStore } from './features/workspaces/stores/useWorkspaceStore'
import { useBoardStore } from './features/boards/stores/useBoardStore'
import { BoardViewCacheProvider } from './features/boards/BoardViewCache'

const showBoardPreview =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'boards'

function readLocation() {
  return {
    path: window.location.pathname.replace(/\/+$/, ''),
    cardId: new URLSearchParams(window.location.search).get('cardId'),
  }
}

function App() {
  const [invitation, setInvitation] = useState(captureInvitation)
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const [passwordResetComplete, setPasswordResetComplete] = useState(false)
  const [{ path, cardId }, setLocation] = useState(readLocation)

  useEffect(() => {
    const handlePopState = () => {
      // Workspace keeps an in-memory Board selection. Returning to its route
      // must not resurrect the last direct Board destination.
      const next = readLocation()
      if (!next.path && path.startsWith('/boards/')) useBoardStore.getState().setCurrentBoardId(null)
      setLocation(next)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [path])

  const handlePasswordReset = () => {
    window.history.replaceState(null, '', '/login')
    setLocation(readLocation())
    setPasswordResetComplete(true)
  }
  const navigateTo = (path: string) => {
    const target = new URL(path, window.location.origin)
    if (isMockMode()) target.searchParams.set('data', 'mock')
    window.history.pushState(null, '', `${target.pathname}${target.search}`)
    setLocation(readLocation())
  }

  const backFromProfile = () => {
    const previous = window.history.state?.profileFrom
    const target = typeof previous === 'string' && /^\/(?:\?|$|(?:boards|workspaces)\/[0-9a-f-]{36}(?:\?|$))/i.test(previous) ? previous : '/'
    navigateTo(target)
  }

  const destination = path.match(/^\/(boards|workspaces)\/([0-9a-f-]{36})$/i)
  const destinationCardId = destination?.[1].toLowerCase() === 'boards' ? cardId : null
  const acceptInvitation = (accepted: AcceptedInvitation) => {
    const destinationPath = `/${accepted.scopeType === 'board' ? 'boards' : 'workspaces'}/${accepted.scopeId}`
    sessionStorage.setItem('flowboard.invitation.notice', `Bạn đã tham gia ${accepted.name}`)
    void useWorkspaceStore.getState().fetchWorkspaces()
    window.history.replaceState(null, '', destinationPath)
    setLocation(readLocation())
    setInvitation(null)
  }
  const content = path === '/forgot-password'
    ? <PasswordRecoveryPage key="forgot" mode="forgot" />
    : path === '/reset-password'
      ? <PasswordRecoveryPage key="reset" mode="reset" onResetSuccess={handlePasswordReset} />
      : invitation
        ? <InvitationPage token={invitation.token} invalid={invitation.invalid} onAccepted={acceptInvitation}
            onCancel={() => { clearInvitation(); window.history.replaceState(null, '', '/'); setLocation(readLocation()); setInvitation(null) }} />
      : isAuthenticated && destination
        ? <InvitationDestination key={`${destination[1]}:${destination[2]}`}
            scope={{ type: destination[1].toLowerCase() === 'boards' ? 'board' : 'workspace', id: destination[2] }}
            cardId={destinationCardId} />
      : path === '/verify-email'
        ? <VerifyEmailPage />
      : path === '/profile'
        ? isAuthenticated
          ? <ProfilePage onBack={backFromProfile} />
          : <LoginPage passwordResetComplete={passwordResetComplete} />
      : path === '/notifications'
        ? isAuthenticated
          ? <NotificationsPage onBack={() => navigateTo('/')} />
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
      <BoardViewCacheProvider>{content}</BoardViewCacheProvider>
    </>
  )
}

export default App
