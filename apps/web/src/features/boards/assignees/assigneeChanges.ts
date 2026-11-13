import { isMockMode } from '../../../dataMode'
import { mockDueDateId } from '../../../mock/dueDateIds'
import { mockAssignableMembers } from '../../../mock/assignees'
import { useBoardStore } from '../stores/useBoardStore'
import type { CardAssignee } from '../types/board.types'

const listeners = new Set<(boardId: string) => void>()
export function subscribeAssigneeChanges(listener: (boardId: string) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function publishAssigneeChange(boardId: string, cardId: string, assignees: CardAssignee[]) {
  const mock = isMockMode()
  const members = mock ? mockAssignableMembers(boardId) : []
  // The mock HTTP boundary uses UUIDs; its local Board model uses readable aliases.
  const localAssignees = mock ? assignees.map(person => ({ ...person,
    id: members.find(member => mockDueDateId(member.id) === mockDueDateId(person.id))?.id ?? person.id,
  })) : assignees
  useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id !== boardId ? board : ({ ...board,
    lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card =>
      (mock ? mockDueDateId(card.id) === mockDueDateId(cardId) : card.id === cardId)
        ? { ...card, assignees: localAssignees } : card) })),
  })) }))
  listeners.forEach(listener => listener(boardId))
}
