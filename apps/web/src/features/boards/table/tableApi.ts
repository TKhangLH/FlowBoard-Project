import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'

export const tableCardSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  listId: z.string().uuid(),
  listTitle: z.string(),
  position: z.string(),
  dueDate: z.iso.datetime({ offset: true }).nullable(),
  assignees: z.array(z.object({ userId: z.string().uuid(), fullName: z.string() })),
  labels: z.array(z.object({ id: z.string().uuid(), name: z.string(), color: z.string() })),
})
export const tableResponseSchema = z.object({
  data: z.object({ cards: z.array(tableCardSchema), nextOffset: z.number().int().nonnegative().nullable() }),
})
export type TableCard = z.infer<typeof tableCardSchema>

let revision = 0
let refreshing = false
const sessionListeners = new Set<() => void>()
export const subscribeTableSession = (listener: () => void) => {
  sessionListeners.add(listener)
  return () => { sessionListeners.delete(listener) }
}
export const getTableSessionRevision = () => revision
useAuthStore.subscribe((state, previous) => {
  if (state.user !== previous.user || state.isAuthenticated !== previous.isAuthenticated
    || (!refreshing && state.token !== previous.token)) {
    revision++
    sessionListeners.forEach(listener => listener())
  }
})

export async function tableRequest(path: string, init: RequestInit) {
  const session = useAuthStore.getState()
  const currentRevision = revision
  const response = await apiRequest<unknown>(
    path,
    init,
    {
      accessToken: session.token,
      isSessionCurrent: () => revision === currentRevision,
      refreshScope: `table:${currentRevision}`,
      onAccessToken: token => {
        refreshing = true
        try { useAuthStore.setState({ token }) } finally { refreshing = false }
      },
      onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
    },
  )
  if (revision !== currentRevision) throw new ApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'SESSION_CHANGED')
  return response
}

export async function getTableCards(boardId: string, offset: number) {
  const response = await tableRequest(`/api/boards/${encodeURIComponent(boardId)}/cards?limit=50&offset=${offset}`, { method: 'GET' })
  const parsed = tableResponseSchema.safeParse(response)
  if (!parsed.success) throw new ApiError('Phản hồi danh sách thẻ từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  return parsed.data.data
}
