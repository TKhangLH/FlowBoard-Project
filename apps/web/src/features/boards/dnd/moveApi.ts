import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { CardMoveWriter } from './model'
import { serverPositionSchema, fractionalPositionSchema, positionForMove } from './position'

const uuid = z.string().uuid()
export const moveCardPayloadSchema = z.object({ targetListId: uuid, position: fractionalPositionSchema }).strict()
const cardResponse = z.object({ data: z.object({
  id: uuid, listId: uuid, title: z.string(), position: z.union([serverPositionSchema, fractionalPositionSchema]),
  dueDate: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}) })

export const cardMoveWriter: CardMoveWriter = {
  enabled: () => !isMockMode(),
  prepare: (intent, before) => positionForMove(before, intent),
  async move(intent, before, signal) {
    const id = uuid.safeParse(intent.cardId)
    const target = uuid.safeParse(intent.targetListId)
    if (!id.success || !target.success) {
      throw new ApiError('Thẻ hoặc danh sách chưa có mã API hợp lệ.', 400, 'INVALID_CARD_ID')
    }
    const body = moveCardPayloadSchema.parse({ targetListId: target.data, position: positionForMove(before, intent) })
    const session = useAuthStore.getState()
    let token = session.token
    const isSessionCurrent = () => {
      const current = useAuthStore.getState()
      return current.user === session.user && current.isAuthenticated === session.isAuthenticated && current.token === token
    }
    const response = await apiRequest<unknown>(`/api/cards/${encodeURIComponent(id.data)}/move`, {
      method: 'PATCH', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }, {
      accessToken: token, isSessionCurrent, refreshScope: session,
      onAccessToken: value => { token = value; useAuthStore.setState({ token: value }) },
      onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
    })
    if (signal.aborted) throw new DOMException('Move request aborted', 'AbortError')
    if (!isSessionCurrent()) throw new ApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'SESSION_CHANGED')
    const parsed = cardResponse.safeParse(response)
    if (!parsed.success || parsed.data.data.id !== id.data || parsed.data.data.listId !== target.data) {
      throw new ApiError('Phản hồi di chuyển thẻ không hợp lệ.', 502, 'INVALID_RESPONSE')
    }
    return { position: parsed.data.data.position }
  },
}
