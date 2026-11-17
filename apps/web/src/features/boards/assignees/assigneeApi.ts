import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'

export const assigneeSchema = z.object({
  id: z.string().min(1), fullName: z.string(), email: z.string(),
  avatarUrl: z.string().nullable(), initials: z.string(),
})
const memberSchema = assigneeSchema.extend({ role: z.string() })
const mutationSchema = z.object({ cardId: z.string(), assignees: z.array(assigneeSchema) })

// Invalidate in-flight requests across logout/login, including the same account.
let revision = 0
useAuthStore.subscribe((state, previous) => {
  if (state.user !== previous.user || state.token !== previous.token
    || state.isAuthenticated !== previous.isAuthenticated) revision++
})
export const assigneeSessionRevision = () => revision

async function request<T>(path: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
  const session = useAuthStore.getState()
  const started = revision
  const response = await apiRequest<unknown>(path, init, {
    accessToken: session.token,
    // This API client has no session-scoped refresh support yet.
    refreshOnUnauthorized: false,
  })
  if (revision !== started) throw new ApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409)
  const result = z.object({ data: schema }).safeParse(response)
  if (!result.success) throw new ApiError('Phản hồi thành viên từ máy chủ không hợp lệ.', 502)
  return result.data.data
}

export const assigneeApi = {
  members: (boardId: string) => request(`/api/boards/${encodeURIComponent(boardId)}/assignable-members`, { method: 'GET' }, z.array(memberSchema)),
  async toggle(cardId: string, userId: string, selected: boolean) {
    const path = `/api/cards/${encodeURIComponent(cardId)}/assignees`
    const result = await request(selected ? path : `${path}/${encodeURIComponent(userId)}`,
      selected ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userIds: [userId] }) }
        : { method: 'DELETE' }, mutationSchema)
    if (result.cardId !== cardId || new Set(result.assignees.map(member => member.id)).size !== result.assignees.length
      || result.assignees.some(member => member.id === userId) !== selected) {
      throw new ApiError('Phản hồi phân công không hợp lệ.', 502)
    }
    return result.assignees
  },
}
