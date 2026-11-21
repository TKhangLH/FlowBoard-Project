import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { cardCommentSchema, commentRequestSchema, mentionSuggestionSchema, type MentionSelection, type MentionSuggestion, type CardCommentDto, type CommentDeleteResponseDto } from './comment'
import { trimMentionDraft } from './mention'

function readData<T>(schema: z.ZodType<T>, response: unknown): T {
  const parsed = z.object({ data: schema }).safeParse(response)
  if (!parsed.success) {
    throw new ApiError('Phản hồi bình luận từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  }
  return parsed.data.data
}

// A logout/login cycle must invalidate old requests even for the same user/token.
// Refreshing this session's access token does not start a new session.
let sessionRevision = 0
export const getCommentSessionRevision = () => sessionRevision
let refreshingToken = false
useAuthStore.subscribe((state, previous) => {
  if (state.user !== previous.user || state.isAuthenticated !== previous.isAuthenticated
    || (!refreshingToken && state.token !== previous.token)) sessionRevision++
})

const authOptions = () => {
  const state = useAuthStore.getState()
  const revision = sessionRevision
  return {
    accessToken: state.token,
    isSessionCurrent: () => revision === sessionRevision,
    refreshScope: `comments:${revision}`,
    onAccessToken: (nextToken: string) => {
      refreshingToken = true
      try {
        useAuthStore.setState({ token: nextToken, isAuthenticated: true })
      } finally {
        refreshingToken = false
      }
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

async function requestComments(path: string, init: RequestInit): Promise<unknown> {
  const options = authOptions()
  const response = await apiRequest<unknown>(path, init, options)
  // Parsing a successful body is asynchronous too; recheck before using its data.
  if (!options.isSessionCurrent()) {
    throw new ApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'SESSION_CHANGED')
  }
  return response
}

export const commentApi = {
  async getMentionSuggestions(cardId: string, query: string, signal?: AbortSignal): Promise<MentionSuggestion[]> {
    const response = await requestComments(
      `/api/cards/${encodeURIComponent(cardId)}/mention-suggestions?q=${encodeURIComponent(query)}`,
      { method: 'GET', signal },
    )
    return readData(z.array(mentionSuggestionSchema), response)
  },
  async getCardComments(cardId: string): Promise<CardCommentDto[]> {
    const response = await requestComments(
      `/api/cards/${encodeURIComponent(cardId)}/comments`,
      { method: 'GET' },
    )
    return readData(z.array(cardCommentSchema), response)
  },

  async createComment(cardId: string, content: string, mentions?: MentionSelection[]): Promise<CardCommentDto> {
    const body = commentRequestSchema.parse(mentions ? trimMentionDraft({ content, mentions }) : { content })
    const response = await requestComments(
      `/api/cards/${encodeURIComponent(cardId)}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    return readData(cardCommentSchema, response)
  },

  async updateComment(commentId: string, content: string, mentions?: MentionSelection[]): Promise<CardCommentDto> {
    const body = commentRequestSchema.parse(mentions ? trimMentionDraft({ content, mentions }) : { content })
    const response = await requestComments(
      `/api/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    return readData(cardCommentSchema, response)
  },

  async deleteComment(commentId: string): Promise<CommentDeleteResponseDto> {
    const response = await requestComments(
      `/api/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
    )
    return readData(z.object({ success: z.literal(true) }), response)
  },
}
