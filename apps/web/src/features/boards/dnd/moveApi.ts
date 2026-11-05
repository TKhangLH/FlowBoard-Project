import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { CardMoveWriter } from './model'
import { serverPositionSchema } from './position'

const uuid = z.string().uuid()
const cardResponse = z.object({ data: z.object({
  id: uuid, listId: uuid, title: z.string(), position: serverPositionSchema,
  dueDate: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}) })

export const cardMoveWriter: CardMoveWriter = {
  enabled: () => !isMockMode(),
  async move(intent, before, signal) {
    const id = uuid.safeParse(intent.cardId)
    const target = uuid.safeParse(intent.targetListId)
    if (!id.success || !target.success) {
      throw new ApiError('Thẻ hoặc danh sách chưa có mã API hợp lệ.', 400, 'INVALID_CARD_ID')
    }
    const list = before.lists.find(item => item.id === intent.targetListId)
    const neighborKey = (neighborId: string | null) => {
      if (neighborId === null) return null
      const position = list?.cards.find(card => card.id === neighborId)?.position
      if (!position) throw new ApiError('Thiếu khóa thứ tự của thẻ bên cạnh. API hiện chưa hỗ trợ đọc lại vị trí thẻ cũ.', 400, 'MISSING_POSITION')
      if (!serverPositionSchema.safeParse(position).success) {
        throw new ApiError('Khóa thứ tự của thẻ bên cạnh không hợp lệ. API hiện chưa hỗ trợ đọc lại vị trí thẻ cũ.', 400, 'INVALID_POSITION')
      }
      return position
    }
    const body = { targetListId: target.data,
      prevKey: neighborKey(intent.previousCardId), nextKey: neighborKey(intent.nextCardId) }
    if (body.prevKey !== null && body.nextKey !== null && body.prevKey >= body.nextKey) {
      throw new ApiError('Thứ tự thẻ không khớp với khóa vị trí từ máy chủ. Không thể lưu vị trí này.', 400, 'INVALID_POSITION')
    }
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
