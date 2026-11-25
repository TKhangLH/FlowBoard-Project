import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { useAuthStore } from '../src/features/auth/stores/useAuthStore'
import { useBoardStore } from '../src/features/boards/stores/useBoardStore'
import { readActiveBoard } from '../src/features/boards/archive/archiveApi'
import { CardAttachments } from '../src/features/boards/attachments/CardAttachments'
import { KanbanCard } from '../src/features/boards/components/KanbanCard'
import { ListCardItem } from '../src/features/boards/list/ListCardItem'
import { CardDetailsContext } from '../src/features/boards/labels/CardDetailsContext'

declare global {
  interface Window {
    __PBI046_FIXTURE__: {
      boardId: string; workspaceId: string; cardId: string; token: string
      user: { id: string; name: string; email: string }
    }
  }
}
const seed = window.__PBI046_FIXTURE__
// Test-only bundle served by the guarded local harness. No app configuration
// or real account is loaded; Playwright supplies an ephemeral synthetic actor.
useAuthStore.setState({ user: seed.user, token: seed.token, isAuthenticated: true })
export function Fixture() {
  const [opened, setOpened] = useState(0)
  const board = useBoardStore(state => state.boards[0])
  const list = board.lists.find(item => item.cards.some(card => card.id === seed.cardId))!
  const card = list.cards.find(item => item.id === seed.cardId)!
  return <CardDetailsContext.Provider value={{ board, openCard: () => setOpened(value => value + 1) }}>
    <h1>PBI-046 local integration</h1>
    <output aria-label="Số lần mở chi tiết thẻ">{opened}</output>
    <section aria-label="Kanban"><ul><KanbanCard card={card} boardId={board.id} canUpdate /></ul></section>
    <section aria-label="List"><ListCardItem card={card} list={list} board={board} /></section>
    <CardAttachments board={board} card={card} onSaved={() => {}} />
  </CardDetailsContext.Provider>
}
async function mount() {
  useBoardStore.setState({ boards: [{ id: seed.boardId, name: 'Synthetic', workspaceId: seed.workspaceId,
    role: 'Member', lists: await readActiveBoard(seed.boardId) }] })
  createRoot(document.getElementById('root')!).render(<Fixture />)
}
void mount()
