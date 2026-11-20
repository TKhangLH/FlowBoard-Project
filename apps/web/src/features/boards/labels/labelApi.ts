import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import type { BoardLabel } from '../types/board.types'

export const labelColorEnum = z.enum(['red', 'orange', 'green', 'blue', 'purple', 'gray'])

export const labelDtoSchema = z.object({
  id: z.string(),
  boardId: z.string(),
  name: z.string(),
  color: z.string(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
})

export type LabelDto = z.infer<typeof labelDtoSchema>

export function toBoardLabel(dto: LabelDto): BoardLabel {
  const parsedColor = labelColorEnum.safeParse(dto.color)
  return {
    id: dto.id,
    name: dto.name,
    color: parsedColor.success ? parsedColor.data : 'gray',
  }
}

async function labelRequest<T>(
  path: string,
  init: RequestInit,
  schema: z.ZodType<T>,
): Promise<T> {
  const session = useAuthStore.getState()
  let token = session.token
  const isSessionCurrent = () => {
    const current = useAuthStore.getState()
    return current.user === session.user && current.isAuthenticated === session.isAuthenticated && current.token === token
  }

  const response = await apiRequest<unknown>(path, init, {
    accessToken: token,
    isSessionCurrent,
    refreshScope: session,
    onAccessToken: value => { token = value; useAuthStore.setState({ token: value }) },
    onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
  })

  const result = schema.safeParse(response)
  if (!result.success) {
    throw new ApiError('Phản hồi dữ liệu nhãn từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  }
  return result.data
}

export const labelApi = {
  async boardLabels(boardId: string): Promise<BoardLabel[]> {
    if (isMockMode()) {
      return useBoardStore.getState().getBoardById(boardId)?.labels ?? []
    }
    const result = await labelRequest(
      `/api/boards/${encodeURIComponent(boardId)}/labels`,
      { method: 'GET' },
      z.object({ data: z.array(labelDtoSchema) }),
    )
    return result.data.map(toBoardLabel)
  },

  async createLabel(boardId: string, input: { name: string; color: string }): Promise<BoardLabel> {
    const result = await labelRequest(
      `/api/boards/${encodeURIComponent(boardId)}/labels`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      z.object({ data: labelDtoSchema }),
    )
    return toBoardLabel(result.data)
  },

  async updateLabel(
    boardId: string,
    labelId: string,
    input: { name?: string; color?: string },
  ): Promise<BoardLabel> {
    const result = await labelRequest(
      `/api/boards/${encodeURIComponent(boardId)}/labels/${encodeURIComponent(labelId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      z.object({ data: labelDtoSchema }),
    )
    return toBoardLabel(result.data)
  },

  async deleteLabel(boardId: string, labelId: string): Promise<void> {
    await labelRequest(
      `/api/boards/${encodeURIComponent(boardId)}/labels/${encodeURIComponent(labelId)}`,
      { method: 'DELETE' },
      z.object({ message: z.string().optional() }),
    )
  },

  async getCardLabels(cardId: string): Promise<BoardLabel[]> {
    const result = await labelRequest(
      `/api/cards/${encodeURIComponent(cardId)}/labels`,
      { method: 'GET' },
      z.object({ data: z.array(labelDtoSchema) }),
    )
    return result.data.map(toBoardLabel)
  },

  async assignLabel(cardId: string, labelId: string): Promise<BoardLabel[]> {
    const result = await labelRequest(
      `/api/cards/${encodeURIComponent(cardId)}/labels`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ labelId }),
      },
      z.object({ data: z.array(labelDtoSchema) }),
    )
    return result.data.map(toBoardLabel)
  },

  async unassignLabel(cardId: string, labelId: string): Promise<void> {
    await labelRequest(
      `/api/cards/${encodeURIComponent(cardId)}/labels/${encodeURIComponent(labelId)}`,
      { method: 'DELETE' },
      z.object({ message: z.string().optional() }),
    )
  },
}

const boardLabelRequestVersions = new Map<string, number>()

/** Load the authoritative Board label catalog and replace the cached copy. */
export async function syncBoardLabels(boardId: string): Promise<BoardLabel[]> {
  const version = (boardLabelRequestVersions.get(boardId) ?? 0) + 1
  boardLabelRequestVersions.set(boardId, version)
  const labels = await labelApi.boardLabels(boardId)
  if (boardLabelRequestVersions.get(boardId) === version) {
    useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id === boardId
      ? { ...board, labels, labelsUnsaved: false }
      : board) }))
  }
  return labels
}

