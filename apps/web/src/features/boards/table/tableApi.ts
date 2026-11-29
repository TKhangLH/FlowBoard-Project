import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { apiSessionRevision, subscribeApiSession } from '../../auth/apiSession'
import { getApiAuthOptions } from '../../auth/stores/useAuthStore'
import { attachmentDtoSchema, coverColorSchema } from '../attachments/attachment'

export const tableCardSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable().optional(),
  listId: z.string().uuid(),
  listTitle: z.string(),
  position: z.string(),
  coverAttachment: attachmentDtoSchema.refine(file => file.isImage && file.isCover).nullable().optional(),
  coverColor: coverColorSchema.nullish(),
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

export const subscribeTableSession = subscribeApiSession
export const getTableSessionRevision = apiSessionRevision

export async function tableRequest(path: string, init: RequestInit) {
  const auth = getApiAuthOptions()
  const response = await apiRequest<unknown>(path, init, auth)
  if (!auth.isSessionCurrent()) throw new ApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', 409, 'SESSION_CHANGED')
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
