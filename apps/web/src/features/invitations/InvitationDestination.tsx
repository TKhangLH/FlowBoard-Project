import { useEffect, useState } from 'react'
import { LogOut } from 'lucide-react'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { KanbanBoard } from '../boards/components/KanbanBoard'
import { useBoardStore } from '../boards/stores/useBoardStore'
import type { Board } from '../boards/types/board.types'
import { invitationApi, invitationError, type InvitationScope } from './invitationApi'
import { WorkspacePage } from '../workspaces/pages/WorkspacePage'
import { AppHeader } from '../../shared'
import { NotificationBell } from '../notifications'
import { isMockMode } from '../../dataMode'
import { searchMockId } from '../search/mock/searchFixture'
import { navigateSearchPath } from '../search/searchNavigation'

/** A Board invitation grants no Workspace membership: read the Board directly. */
export function InvitationDestination({ scope, cardId }: { scope: InvitationScope; cardId: string | null }) {
  const userId = useAuthStore(state => state.user?.id)
  const user = useAuthStore(state => state.user)
  const logout = useAuthStore(state => state.logout)
  const boards = useBoardStore(state => state.boards)
  const [readyKey, setReadyKey] = useState('')
  const [failure, setFailure] = useState({ key: '', message: '' })
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState(() => sessionStorage.getItem('flowboard.invitation.notice') ?? '')
  const scopeId = scope.id
  const mock = isMockMode()
  const mockBoard = mock ? boards.find(board => !board.isArchived && searchMockId(board.id) === scopeId) : undefined
  const mockBoardId = mockBoard?.id
  const loadKey = `${scopeId}:${userId}:${cardId}:${attempt}`
  const error = mock ? (mockBoard ? '' : 'Board không tồn tại hoặc không còn truy cập được.')
    : failure.key === loadKey ? failure.message : ''
  useEffect(() => {
    if (scope.type === 'workspace') return
    if (mock) {
      if (mockBoardId) useBoardStore.getState().setCurrentBoardId(mockBoardId)
      return
    }
    let active = true
    void Promise.all([invitationApi.board(scopeId), invitationApi.members({ type: 'board', id: scopeId })]).then(async ([metadata, members]) => {
      if (!active) return
      const role = members.find(member => member.id === userId)?.role
      if (role !== 'Admin' && role !== 'Member' && role !== 'Observer') throw new Error('Missing membership')
      useBoardStore.setState(state => {
        const existing = state.boards.find(board => board.id === scopeId)
        // GET Board exposes id/name only. Empty parent means unavailable metadata,
        // and is never used for a Workspace request or a membership grant.
        const board: Board = { ...existing, ...metadata, role, workspaceId: existing?.workspaceId ?? '', lists: existing?.lists ?? [] }
        return { boards: [...state.boards.filter(item => item.id !== board.id), board], currentBoardId: board.id }
      })
      // Always revalidate active Lists/Cards for a direct URL, including cached
      // Boards and card-to-card navigation after archive/delete changes.
      await useBoardStore.getState().fetchBoardListsById(scopeId)
      if (active) setReadyKey(loadKey)
    }).catch(err => {
      if (active) {
        const isForbidden = (err as { status?: number })?.status === 403
        setFailure({ key: loadKey, message: isForbidden ? 'Bạn không còn quyền truy cập Board này.' : invitationError(err) })
      }
    })
    return () => { active = false }
  }, [scope.type, scopeId, userId, loadKey, mock, mockBoardId])
  useEffect(() => {
    if (!notice || scope.type === 'workspace') return
    sessionStorage.removeItem('flowboard.invitation.notice')
    const timer = window.setTimeout(() => setNotice(''), 5000)
    return () => window.clearTimeout(timer)
  }, [notice, scope.type])
  if (scope.type === 'workspace') return <WorkspacePage initialWorkspaceId={scope.id} />
  const board = mock ? mockBoard : readyKey === loadKey ? boards.find(item => item.id === scope.id) : null
  const cardUnavailable = board && cardId && !board.lists.some(list => !list.isArchived && list.cards.some(card => !card.isArchived && (mock ? searchMockId(card.id) : card.id) === cardId))
  return <div className="min-h-screen" style={{ background: 'var(--clr-bg)', color: 'var(--clr-text)' }}>
    <AppHeader badge="Bảng Kanban"><div className="flex items-center gap-3">
      <NotificationBell />
      <span className="hidden text-sm text-[var(--clr-text-muted)] sm:inline">{user?.name || user?.email || 'Người dùng'}</span>
      <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium text-[var(--clr-text-muted)]" style={{ borderColor: 'var(--clr-border)', backgroundColor: 'var(--clr-surface-page)' }}><LogOut className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden sm:inline">Đăng xuất</span></button>
    </div></AppHeader>
    <main className="p-4">
    {notice && <p role="status" className="mx-auto mb-3 max-w-7xl rounded-lg border px-3 py-2 text-sm font-medium" style={{ borderColor: 'var(--clr-due-done-border)', backgroundColor: 'var(--clr-due-done-bg)', color: 'var(--clr-due-done-text)' }}>{notice}</p>}
    {cardUnavailable && <p role="status" className="mx-auto mb-3 max-w-7xl rounded-lg border px-3 py-2 text-sm font-medium" style={{ borderColor: 'var(--clr-due-upcoming-border)', backgroundColor: 'var(--clr-due-upcoming-bg)', color: 'var(--clr-due-upcoming-text)' }}>
      Không thể mở thẻ này. Thẻ có thể đã được lưu trữ hoặc xóa.
    </p>}
    {board ? <KanbanBoard board={board} onBack={() => { useBoardStore.getState().setCurrentBoardId(null); navigateSearchPath('/') }} /> : error
      ? <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center px-4">
          <div className="flex max-w-md flex-col items-center gap-4 text-center">
            <p role="alert" className="text-base font-medium text-red-400">{error}</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button type="button" onClick={() => setAttempt(value => value + 1)} className="rounded-lg border px-4 py-2 text-sm font-semibold transition-colors hover:bg-[var(--clr-surface-hover)]" style={{ borderColor: 'var(--clr-border)', backgroundColor: 'var(--clr-surface-page)', color: 'var(--clr-text)' }}>Thử lại</button>
              <button type="button" onClick={() => navigateSearchPath('/')} className="rounded-lg border px-4 py-2 text-sm font-medium transition-colors hover:bg-[var(--clr-surface-hover)]" style={{ borderColor: 'var(--clr-border)', color: 'var(--clr-text-muted)' }}>Về Workspace</button>
            </div>
          </div>
        </div>
      : <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center px-4">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" aria-hidden="true" />
            <p role="status" className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--clr-text)' }}>Đang mở Board…</p>
          </div>
        </div>}
    </main>
  </div>
}
