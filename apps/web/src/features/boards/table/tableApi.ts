import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { attachmentDtoSchema } from '../attachments/attachment'

export const tableCardSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  listId: z.string().uuid(),
  listTitle: z.string(),
  position: z.string(),
  coverAttachment: attachmentDtoSchema.refine(file => file.isImage && file.isCover).nullable().optional(),
  dueDate: z.iso.datetime({ offset: true }).nullable(),
  assignees: z.array(z.object({
    userId: z.string().uuid(),
    fullName: z.string(),
    avatarUrl: z.string().nullable().optional(),
  })),
  labels: z.array(z.object({ id: z.string().uuid(), name: z.string(), color: z.string() })),
  labelIds: z.array(z.string()).optional(),
}).refine(card => !card.coverAttachment || card.coverAttachment.cardId === card.id, 'Cover belongs to another card')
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

export type TableSort = { sortBy: 'title' | 'dueDate'; sortDirection: 'asc' | 'desc' }
export type TableFilters = {
  listId?: string
  assigneeId?: string
  labelId?: string
  dueDateFilter?: 'overdue' | 'upcoming' | 'no_due_date' | 'has_due_date'
}
export type TableQuery = TableFilters & { groupBy?: 'list' } & Partial<TableSort>

export async function getTableCards(boardId: string, offset: number, query: TableQuery = {}) {
  const params = new URLSearchParams({ limit: '50', offset: String(offset), archived: 'false' })
  for (const key of ['listId', 'assigneeId', 'labelId', 'dueDateFilter', 'groupBy'] as const) {
    if (query[key]) params.set(key, query[key])
  }
  if (query.sortBy) {
    params.set('sortBy', query.sortBy)
    params.set('sortDirection', query.sortDirection ?? 'asc')
  }
  const response = await tableRequest(`/api/boards/${encodeURIComponent(boardId)}/cards?${params}`, { method: 'GET' })
  const parsed = tableResponseSchema.safeParse(response)
  if (!parsed.success) throw new ApiError('Phản hồi danh sách thẻ từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  return parsed.data.data
}
