import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import * as dataMode from '../../../dataMode'
import * as apiModule from '../../../api'
import { KanbanBoard } from '../components/KanbanBoard'
import { BOARD_ERROR_MESSAGES } from '../constants/board.constants'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'

const roleCases: { role: unknown; allowed: boolean }[] = [
  { role: 'Admin', allowed: true },
  { role: 'Member', allowed: true },
  { role: 'Observer', allowed: false },
  { role: undefined, allowed: false },
  { role: 'OWNER', allowed: false },
  { role: 'Guest', allowed: false },
]

function boardWithRole(role: unknown): Board {
  return {
    id: 'card-permission-board',
    workspaceId: 'card-permission-workspace',
    name: 'Card permissions',
    // Deliberately include invalid external roles to test default-deny.
    role: role as Board['role'],
    lists: [{ id: 'card-permission-list', title: 'Todo', cards: [] }],
  }
}

describe('PBI-011 merge with PBI-009: card creation permissions', () => {
  beforeEach(() => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(true)
    useBoardStore.setState({
      boards: [],
      currentBoardId: null,
      errorMessage: null,
      isLoading: false,
      simulateCardError: false,
    })
  })

  afterEach(() => vi.restoreAllMocks())

  it.each(roleCases)('store enforces card:create for $role', async ({ role, allowed }) => {
    const board = boardWithRole(role)
    useBoardStore.setState({ boards: [board] })
    const result = await useBoardStore.getState().addCard(board.id, board.lists[0].id, '  New card  ')
    const cards = useBoardStore.getState().boards[0].lists[0].cards

    expect(result.success).toBe(allowed)
    if (allowed) {
      expect(cards).toHaveLength(1)
      expect(cards[0].title).toBe('New card')
      expect(result.card?.id).toBe(cards[0].id)
    } else {
      expect(result.error).toBe(BOARD_ERROR_MESSAGES.FORBIDDEN)
      expect(cards).toHaveLength(0)
      expect(useBoardStore.getState().boards[0]).toBe(board)
    }
  })

  it.each(roleCases)('render shows card creation only when allowed for $role', ({ role, allowed }) => {
    const board = boardWithRole(role)
    useBoardStore.setState({ boards: [board] })
    const html = renderToString(<KanbanBoard board={board} onBack={() => {}} />)
    expect(html.includes('Thêm thẻ')).toBe(allowed)
  })

  it('preserves API mode without creating a local card when API fails', async () => {
    vi.mocked(dataMode.isMockMode).mockReturnValue(false)
    vi.spyOn(apiModule, 'apiRequest').mockRejectedValue(new apiModule.ApiError('API error', 500))
    const board = boardWithRole('Admin')
    useBoardStore.setState({ boards: [board] })

    const result = await useBoardStore.getState().addCard(board.id, board.lists[0].id, 'New card')

    expect(result.success).toBe(false)
    expect(useBoardStore.getState().boards[0]).toBe(board)
    expect(useBoardStore.getState().boards[0].lists[0].cards).toHaveLength(0)
  })
})
