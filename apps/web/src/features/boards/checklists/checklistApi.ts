import { apiRequest } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type {
  CardChecklistsResponseDto,
  ChecklistDto,
  ChecklistItemUpdateResponseDto,
} from './checklist'

interface ApiEnvelope<T> {
  data: T
}

function authOptions() {
  const session = useAuthStore.getState()
  return {
    accessToken: session.token,
    onAccessToken: (token: string) => useAuthStore.setState({ token }),
    onUnauthorized: () =>
      useAuthStore.setState({
        user: null,
        token: null,
        isAuthenticated: false,
      }),
  }
}

export const checklistApi = {
  async getCardChecklists(cardId: string): Promise<CardChecklistsResponseDto> {
    const response = await apiRequest<ApiEnvelope<CardChecklistsResponseDto>>(
      `/api/cards/${encodeURIComponent(cardId)}/checklists`,
      { method: 'GET' },
      authOptions(),
    )
    return response.data
  },

  async createChecklist(cardId: string, title: string): Promise<ChecklistDto> {
    const response = await apiRequest<ApiEnvelope<ChecklistDto>>(
      `/api/cards/${encodeURIComponent(cardId)}/checklists`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      },
      authOptions(),
    )
    return response.data
  },

  async createChecklistItem(
    checklistId: string,
    content: string,
  ): Promise<ChecklistItemUpdateResponseDto> {
    const response = await apiRequest<ApiEnvelope<ChecklistItemUpdateResponseDto>>(
      `/api/checklists/${encodeURIComponent(checklistId)}/items`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      },
      authOptions(),
    )
    return response.data
  },

  async toggleChecklistItem(
    itemId: string,
    isCompleted: boolean,
  ): Promise<ChecklistItemUpdateResponseDto> {
    const response = await apiRequest<ApiEnvelope<ChecklistItemUpdateResponseDto>>(
      `/api/checklist-items/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isCompleted }),
      },
      authOptions(),
    )
    return response.data
  },
}
