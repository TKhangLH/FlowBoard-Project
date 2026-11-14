import { isMockMode } from '../../../dataMode'
import { mockDueDateId } from '../../../mock/dueDateIds'
import { useBoardStore } from '../stores/useBoardStore'

export const LIST_CATALOG_UNAVAILABLE = 'Chưa có nguồn danh mục List đầy đủ của Board. Chưa thể xác nhận Board hoặc List rỗng.'

/** Only the mock Board model contains a complete catalog and all List cards.
 * Production Board reads supply metadata and retain a partial local cache.
 * Do not promote that cache to an authoritative catalog.
 */
export function useListCatalog(boardId: string) {
  const board = useBoardStore(state => state.getBoardById(boardId))
  const loading = useBoardStore(state => state.isLoading)
  const error = useBoardStore(state => state.errorMessage)
  if (loading) return { status: 'loading' as const, lists: [] }
  if (error) return { status: 'error' as const, lists: [] }
  if (!isMockMode() || !board || board.id !== boardId) {
    return { status: 'unavailable' as const, lists: [] }
  }
  return { status: 'ready' as const, lists: board.lists.map(list => ({
    ...list, id: mockDueDateId(list.id),
  })) }
}
