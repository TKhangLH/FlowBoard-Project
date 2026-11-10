import { z } from 'zod'
import { ApiError } from '../../../api'
import { tableRequest } from './tableApi'

export const hiddenColumnSchema = z.enum(['assignees', 'description', 'dueDate'])
export type HiddenColumn = z.infer<typeof hiddenColumnSchema>
const preferencesSchema = z.object({ data: z.object({
  hiddenColumns: z.array(hiddenColumnSchema).refine(ids => new Set(ids).size === ids.length),
}) })

async function requestPreferences(boardId: string, init: RequestInit) {
  const response = await tableRequest(`/api/boards/${encodeURIComponent(boardId)}/table-view/preferences`, init)
  const parsed = preferencesSchema.safeParse(response)
  if (!parsed.success) throw new ApiError('Phản hồi tùy chỉnh cột không hợp lệ.', 502, 'INVALID_RESPONSE')
  return parsed.data.data.hiddenColumns
}

export const getTablePreferences = (boardId: string) => requestPreferences(boardId, { method: 'GET' })
export function putTablePreferences(boardId: string, hiddenColumns: HiddenColumn[]) {
  const unique = z.array(hiddenColumnSchema).parse([...new Set(hiddenColumns)])
  return requestPreferences(boardId, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hiddenColumns: unique }) })
}
