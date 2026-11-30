import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CardDetailsModal } from '../src/features/boards/components/CardDetailsModal'
import { useBoardStore } from '../src/features/boards/stores/useBoardStore'
import { useAuthStore } from '../src/features/auth/stores/useAuthStore'
import { apiRequest } from '../src/api'
import type { Board } from '../src/features/boards/types/board.types'
import '../src/index.css'

const fixtureId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
declare global {
  interface Window {
    __pbi037: number
    pbi037: {
      role: (role?: string) => void
      navigate: (boardId: string) => void
      removeMembership: () => void
      account: () => void
      open: () => void
      freshAssignees: () => void
      assigneeIds: () => string[]
    }
  }
}
const user = { id: fixtureId(4), name: 'Synthetic member', email: 'synthetic@example.test' }
useAuthStore.setState({ user, token: 'synthetic-pbi037', isAuthenticated: true })
const initial: Board = { id: fixtureId(1), workspaceId: fixtureId(5), name: 'Synthetic Board', role: 'Member', lists: [
  { id: fixtureId(6), title: 'Synthetic list', cards: [{ id: fixtureId(2), title: 'Synthetic card' }] },
] }
useBoardStore.setState({ boards: [initial], currentBoardId: initial.id })

export function Harness() {
  const board = useBoardStore(state => state.boards.find(item => item.id === state.currentBoardId))
  const card = board?.lists[0]?.cards[0]
  const [ready, setReady] = useState(false)
  const [opened, setOpened] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    window.pbi037 = {
      role: role => useBoardStore.setState(state => ({ boards: state.boards.map(item => ({ ...item, role: role as Board['role'] })) })),
      navigate: boardId => useBoardStore.getState().setCurrentBoardId(boardId),
      removeMembership: () => useBoardStore.setState({ boards: [] }),
      account: () => useAuthStore.setState({ user: { ...user, id: fixtureId(9) }, token: 'synthetic-other' }),
      open: () => setOpened(true),
      freshAssignees: () => useBoardStore.setState(state => ({ boards: state.boards.map(board => ({ ...board,
        lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => ({ ...card,
          assignees: [{ id: fixtureId(11), fullName: 'Synthetic fresh member', email: 'fresh@example.test', avatarUrl: null, initials: 'F' }],
        })) })),
      })) })),
      assigneeIds: () => useBoardStore.getState().boards[0]?.lists[0]?.cards[0]?.assignees?.map(member => member.id) ?? [],
    }
    let current = true
    apiRequest<{ data: { description: string } }>(`/api/cards/${fixtureId(2)}`, { method: 'GET' }).then(response => {
      if (!current) return
      useBoardStore.setState(state => ({ boards: state.boards.map(item => ({ ...item, lists: item.lists.map(list => ({
        ...list, cards: list.cards.map(item => ({ ...item, description: response.data.description })),
      })) })) }))
      setReady(true)
    }).catch(() => { if (current) setError('Synthetic fixture did not load') })
    return () => { current = false }
  }, [])
  return <main><p>Local synthetic fixture — no real backend.</p>{error && <p role="alert">{error}</p>}
    <button onClick={() => setOpened(true)}>Mở lại thẻ fixture</button>
    {ready && opened && board && card && <CardDetailsModal board={board} card={card} onClose={() => setOpened(false)} />}
  </main>
}
createRoot(document.getElementById('root')!).render(import.meta.env.DEV ? <Harness /> : null)
