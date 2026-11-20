import { apiRequest } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { ArchivedBoard } from '../types/board.types'

function getAuthOptions() {
  const session = useAuthStore.getState()
  return {
    accessToken: session.token,
    onAccessToken: (token: string) => useAuthStore.setState({ token }),
    onUnauthorized: () => useAuthStore.getState().logout(),
  }
}

export interface BoardArchiveResponse {
  data: {
    id: string
    workspaceId: string
    name: string
    isArchived: boolean
    activity?: string
  }
}

export interface BoardDeleteResponse {
  data: {
    id: string
    deleted: boolean
    activity?: string
  }
}

export const boardArchiveApi = {
  async getArchivedBoards(workspaceId: string): Promise<ArchivedBoard[]> {
    const res = await apiRequest<{ data: ArchivedBoard[] }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/boards?archived=true`,
      { method: 'GET' },
      getAuthOptions()
    )
    return res.data
  },

  async archiveBoard(boardId: string): Promise<BoardArchiveResponse['data']> {
    const res = await apiRequest<BoardArchiveResponse>(
      `/api/boards/${encodeURIComponent(boardId)}/archive`,
      { method: 'PATCH' },
      getAuthOptions()
    )
    return res.data
  },

  async restoreBoard(boardId: string): Promise<BoardArchiveResponse['data']> {
    const res = await apiRequest<BoardArchiveResponse>(
      `/api/boards/${encodeURIComponent(boardId)}/restore`,
      { method: 'PATCH' },
      getAuthOptions()
    )
    return res.data
  },

  async deleteBoardPermanently(boardId: string): Promise<BoardDeleteResponse['data']> {
    const res = await apiRequest<BoardDeleteResponse>(
      `/api/boards/${encodeURIComponent(boardId)}`,
      { method: 'DELETE' },
      getAuthOptions()
    )
    return res.data
  },
}
