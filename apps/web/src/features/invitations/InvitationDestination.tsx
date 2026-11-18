import { useEffect, useState } from 'react'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { KanbanBoard } from '../boards/components/KanbanBoard'
import { useBoardStore } from '../boards/stores/useBoardStore'
import type { Board } from '../boards/types/board.types'
import { invitationApi, invitationError, type InvitationScope } from './invitationApi'
import { WorkspacePage } from '../workspaces/pages/WorkspacePage'

/** A Board invitation grants no Workspace membership: read the Board directly. */
export function InvitationDestination({ scope }: { scope: InvitationScope }) {
  const userId = useAuthStore(state => state.user?.id)
  const boards = useBoardStore(state => state.boards)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const scopeId = scope.id
  useEffect(() => {
    if (scope.type === 'workspace') return
    let active = true
    void Promise.all([invitationApi.board(scopeId), invitationApi.members({ type: 'board', id: scopeId })]).then(([metadata, members]) => {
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
      setReady(true)
    }).catch(err => { if (active) setError(invitationError(err)) })
    return () => { active = false }
  }, [scope.type, scopeId, userId, attempt])
  if (scope.type === 'workspace') return <WorkspacePage initialWorkspaceId={scope.id} />
  const board = ready ? boards.find(item => item.id === scope.id) : null
  return <main className="min-h-screen p-4" style={{ background: 'var(--clr-bg)', color: 'var(--clr-text)' }}>
    {board ? <KanbanBoard board={board} onBack={() => window.location.assign('/')} /> : error
      ? <div><p role="alert">{error}</p><button onClick={() => { setReady(false); setError(''); setAttempt(value => value + 1) }}>Thử lại</button></div>
      : <p role="status">Đang mở Board…</p>}
    <a href="/">Về trang chính</a>
  </main>
}
