import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'

const uuid = z.string().uuid()
const utc = z.iso.datetime()

// Normalize zoned instants at the transport boundary; never send browser-local
// datetime strings. null is the explicit removal operation in contract 017.
export const dueDateRequestSchema = z.object({
  dueDate: z.iso.datetime({ offset: true }).transform(value => new Date(value).toISOString()).nullable(),
}).strict()

export const dueDateCardSchema = z.object({
  id: uuid,
  listId: uuid,
  title: z.string(),
  position: z.string(),
  dueDate: utc.nullable(),
  isOverdue: z.boolean().optional(),
  createdAt: utc,
  updatedAt: utc,
})

export const dueDateResponseSchema = z.object({
  data: dueDateCardSchema,
  message: z.string().optional(),
})

export type DueDateRequest = z.infer<typeof dueDateRequestSchema>
export type DueDateCardDto = z.infer<typeof dueDateCardSchema>
export type DueDateResponse = z.infer<typeof dueDateResponseSchema>
export interface DueDateAdapter {
  update(cardId: string, dueDate: string | null): Promise<DueDateCardDto>
}

/** Prepared against docs/api-contract.md. Not enabled by the UI until the BE
 * route is implemented. Does not add reads or fall back to local on HTTP errors.
 */
export const dueDateApi: DueDateAdapter = {
  async update(cardId, dueDate) {
    const id = uuid.parse(cardId)
    const body = dueDateRequestSchema.parse({ dueDate })
    const session = useAuthStore.getState()
    const response = await apiRequest<unknown>(
      `/api/cards/${encodeURIComponent(id)}/due-date`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      {
        accessToken: session.token,
        onAccessToken: token => useAuthStore.setState({ token }),
        onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
      },
    )
    const parsed = dueDateResponseSchema.safeParse(response)
    if (!parsed.success || parsed.data.data.id !== id) {
      throw new ApiError('Phản hồi hạn chót từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
    }
    // isOverdue is a response-time snapshot. The UI derives the live warning
    // from dueDate + current List via useDueDate, including after a DnD move.
    return parsed.data.data
  },
}
