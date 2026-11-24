import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { mockDueDateId } from '../../../mock/dueDateIds'
import { useAuthStore } from '../../auth/stores/useAuthStore'

export const activitySchema = z.object({
  id: z.string().uuid(),
  cardId: z.string().uuid(),
  actorId: z.string().uuid(),
  actorName: z.string(),
  actorAvatarUrl: z.string().nullable().optional(),
  // PBI-046 attachment/cover names are proposed pending backend agreement.
  type: z.enum(['CARD_CREATED', 'CARD_RENAMED', 'CARD_MOVED', 'CARD_DESCRIPTION_UPDATED', 'CARD_DUE_DATE_UPDATED', 'CARD_ATTACHMENT_ADDED', 'CARD_ATTACHMENT_DELETED', 'CARD_COVER_UPDATED', 'CARD_COVER_REMOVED']),
  content: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.iso.datetime(),
})
export type ActivityLogDto = z.infer<typeof activitySchema>
const responseSchema = z.object({ data: z.array(activitySchema), message: z.string().optional() })

export async function getCardActivities(cardId: string, signal?: AbortSignal): Promise<ActivityLogDto[]> {
  const id = isMockMode() ? mockDueDateId(cardId) : cardId
  const session = useAuthStore.getState()
  let token = session.token
  const isSessionCurrent = () => {
    const current = useAuthStore.getState()
    return current.user === session.user && current.isAuthenticated === session.isAuthenticated && current.token === token
  }
  // Contract 019 has a bounded result, not cursor/offset pagination.
  const response = await apiRequest<unknown>(`/api/cards/${encodeURIComponent(id)}/activities?limit=100`,
    { method: 'GET', signal }, {
      accessToken: token,
      isSessionCurrent,
      refreshScope: session,
      onAccessToken: value => { token = value; useAuthStore.setState({ token: value }) },
      onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
    })
  const parsed = responseSchema.safeParse(response)
  if (!parsed.success || parsed.data.data.some(item => item.cardId !== id)) {
    throw new ApiError('Phản hồi nhật ký hoạt động không hợp lệ.', 502, 'INVALID_RESPONSE')
  }
  return parsed.data.data
}
