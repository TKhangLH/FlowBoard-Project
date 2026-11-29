import { apiRequest } from '../../../api'
import { getApiAuthOptions } from '../../auth/stores/useAuthStore'
import type {
  CardChecklistsResponseDto,
  ChecklistDto,
  ChecklistItemUpdateResponseDto,
} from './checklist'

interface ApiEnvelope<T> {
  data: T
}

export const checklistApi = {
  async getCardChecklists(cardId: string, signal?: AbortSignal): Promise<CardChecklistsResponseDto> {
    const response = await apiRequest<ApiEnvelope<CardChecklistsResponseDto>>(
      `/api/cards/${encodeURIComponent(cardId)}/checklists`,
      { method: 'GET', signal },
      getApiAuthOptions(),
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
      getApiAuthOptions(),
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
      getApiAuthOptions(),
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
      getApiAuthOptions(),
    )
    return response.data
  },
}
