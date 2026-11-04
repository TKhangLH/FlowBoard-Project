import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { cardCommentSchema, commentRequestSchema, type CardCommentDto, type CommentDeleteResponseDto } from './comment'

function readData<T>(schema: z.ZodType<T>, response: unknown): T {
  const parsed = z.object({ data: schema }).safeParse(response)
  if (!parsed.success) {
    throw new ApiError('Phản hồi bình luận từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  }
  return parsed.data.data
}

const authOptions = () => {
  const state = useAuthStore.getState()
  return {
    accessToken: state.token,
    onAccessToken: (nextToken: string) => {
      useAuthStore.setState({ token: nextToken, isAuthenticated: true })
    },
    onUnauthorized: () => {
      useAuthStore.setState({
        user: null,
        token: null,
        isAuthenticated: false,
      })
    },
  }
}

export const commentApi = {
  async getCardComments(cardId: string): Promise<CardCommentDto[]> {
    const response = await apiRequest<unknown>(
      `/api/cards/${encodeURIComponent(cardId)}/comments`,
      { method: 'GET' },
      authOptions(),
    )
    return readData(z.array(cardCommentSchema), response)
  },

  async createComment(cardId: string, content: string): Promise<CardCommentDto> {
    const body = commentRequestSchema.parse({ content })
    const response = await apiRequest<unknown>(
      `/api/cards/${encodeURIComponent(cardId)}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      authOptions(),
    )
    return readData(cardCommentSchema, response)
  },

  async updateComment(commentId: string, content: string): Promise<CardCommentDto> {
    const body = commentRequestSchema.parse({ content })
    const response = await apiRequest<unknown>(
      `/api/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      authOptions(),
    )
    return readData(cardCommentSchema, response)
  },

  async deleteComment(commentId: string): Promise<CommentDeleteResponseDto> {
    const response = await apiRequest<unknown>(
      `/api/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
      authOptions(),
    )
    return readData(z.object({ success: z.literal(true) }), response)
  },
}
