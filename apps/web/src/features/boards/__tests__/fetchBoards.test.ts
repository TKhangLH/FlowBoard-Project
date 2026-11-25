import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))

import { renderToString } from 'react-dom/server'
import { useBoardStore } from '../stores/useBoardStore'
import { KanbanBoard } from '../components/KanbanBoard'

describe('fetchBoards', () => {
  const workspaceId = 'workspace-1'
  const boardId = 'board-1'

  beforeEach(() => {
    useBoardStore.setState({
      boards: [
        {
          id: boardId,
          workspaceId,
          name: 'Board',
          role: 'Admin',
          description: 'Mô tả cũ',
          lists: [
            {
              id: 'list-1',
              title: 'Việc cần làm',
              cards: [{ id: 'card-1', title: 'Card' }],
            },
          ],
        },
      ],
      isLoading: false,
      errorMessage: null,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('preserves cached lists when reloading boards for a workspace', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({
        data: [{
          id: boardId,
          workspaceId,
          name: 'Board đã cập nhật',
          description: 'Mô tả mới',
          role: 'Admin',
          createdAt: '2026-10-30T00:00:00.000Z',
        }],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })),
    )

    await useBoardStore.getState().fetchBoards(workspaceId)

    const updatedBoard = useBoardStore.getState().getBoardById(boardId)
    expect(updatedBoard?.name).toBe('Board đã cập nhật')
    expect(updatedBoard?.description).toBe('Mô tả mới')
    expect(updatedBoard?.role).toBe('Admin')
    expect(
      renderToString(createElement(KanbanBoard, { board: updatedBoard!, onBack: () => {} })),
    ).toContain('Thêm danh sách')
    expect(updatedBoard?.lists).toEqual([
      {
        id: 'list-1',
        title: 'Việc cần làm',
        cards: [{ id: 'card-1', title: 'Card' }],
      },
    ])
  })

  it('fetchBoardListsById nạp đầy đủ danh sách và thẻ cho board', async () => {
    useBoardStore.setState({
      boards: [
        {
          id: 'board-2',
          workspaceId,
          name: 'Board 2',
          role: 'Member',
          description: '',
          lists: [],
        },
      ],
    })

    const mockLists = [
      {
        id: 'list-new',
        title: 'Đang làm',
        cards: [{ id: 'card-new', title: 'Thẻ mới' }],
      },
    ]

    const archiveApi = await import('../archive/archiveApi')
    vi.spyOn(archiveApi, 'readActiveBoard').mockResolvedValueOnce(mockLists as any)

    await useBoardStore.getState().fetchBoardListsById('board-2')

    const updated = useBoardStore.getState().getBoardById('board-2')
    expect(updated?.lists).toEqual(mockLists)
  })
})
