import { apiRequest } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { ViewMode } from '../table/BoardViews'

export interface ViewConfigServerDto {
  id: string
  userId: string
  boardId: string
  viewTypeId: ViewMode
  settings: Record<string, unknown>
  isLastActive: boolean
  updatedAt: string
}

function getAuthOptions() {
  const session = useAuthStore.getState()
  return {
    accessToken: session.token,
    onAccessToken: (token: string) => useAuthStore.setState({ token }),
    onUnauthorized: () => useAuthStore.getState().logout(),
  }
}

export const boardViewConfigApi = {
  async fetchViewConfigs(boardId: string): Promise<ViewConfigServerDto[] | null> {
    const session = useAuthStore.getState()
    if (!session.token && !session.isAuthenticated) {
      return null
    }
    try {
      const res = await apiRequest<{ data: ViewConfigServerDto[] }>(
        `/api/boards/${encodeURIComponent(boardId)}/view-configs`,
        { method: 'GET' },
        getAuthOptions(),
      )
      return Array.isArray(res?.data) ? res.data : []
    } catch {
      return null
    }
  },

  async saveViewConfig(
    boardId: string,
    viewTypeId: ViewMode,
    payload: { settings: Record<string, unknown>; isLastActive?: boolean },
  ): Promise<ViewConfigServerDto | null> {
    const session = useAuthStore.getState()
    if (!session.token && !session.isAuthenticated) {
      return null
    }
    try {
      const res = await apiRequest<{ data: ViewConfigServerDto }>(
        `/api/boards/${encodeURIComponent(boardId)}/view-configs/${encodeURIComponent(viewTypeId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        getAuthOptions(),
      )
      return res.data ?? null
    } catch {
      return null
    }
  },

  async deleteViewConfig(boardId: string, viewTypeId: ViewMode): Promise<boolean> {
    const session = useAuthStore.getState()
    if (!session.token && !session.isAuthenticated) {
      return false
    }
    try {
      const res = await apiRequest<{ data: { success: boolean } }>(
        `/api/boards/${encodeURIComponent(boardId)}/view-configs/${encodeURIComponent(viewTypeId)}`,
        { method: 'DELETE' },
        getAuthOptions(),
      )
      return Boolean(res.data?.success)
    } catch {
      return false
    }
  },
}
