import { apiRequest, ApiError } from '../../api'
import { searchInputSchema, searchResponseSchema, type SearchAdapter } from './searchSchema'
import { searchAuthOptions, subscribeSearchSession } from './searchSession'

export const searchApi: SearchAdapter = async (input, signal) => {
  const query = searchInputSchema.parse(input)
  const params = new URLSearchParams({ q: query.q, type: query.type, page: String(query.page), limit: String(query.limit) })
  if (query.boardId) params.set('boardId', query.boardId)
  const auth = searchAuthOptions()
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  const unsubscribe = subscribeSearchSession(abort)
  if (signal.aborted) abort()
  try {
    controller.signal.throwIfAborted()
    const response = await apiRequest<unknown>(`/api/search?${params}`, {
      method: 'GET', signal: controller.signal, cache: 'no-store',
    }, auth)
    controller.signal.throwIfAborted()
    if (!auth.isSessionCurrent()) throw new ApiError('Phiên đăng nhập đã thay đổi.', 409, 'SESSION_CHANGED')
    const parsed = searchResponseSchema.safeParse(response)
    if (!parsed.success || parsed.data.data.pagination.page !== query.page
      || parsed.data.data.pagination.limit !== query.limit) {
      throw new ApiError('Phản hồi tìm kiếm từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
    }
    return parsed.data.data
  } finally {
    signal.removeEventListener('abort', abort)
    unsubscribe()
  }
}
