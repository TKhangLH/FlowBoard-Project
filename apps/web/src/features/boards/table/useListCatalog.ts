import { isMockMode } from '../../../dataMode'
import { mockDueDateId } from '../../../mock/dueDateIds'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveState } from '../archive/archiveStore'

export const LIST_CATALOG_UNAVAILABLE = 'Chưa có nguồn danh mục List đầy đủ của Board. Chưa thể xác nhận Board hoặc List rỗng.'

/** Archive reads build a complete active catalog from every server page.
 * Until that succeeds, production metadata/local cache is not authoritative.
 */
export function useListCatalog(boardId: string) {
  const board = useBoardStore(state => state.getBoardById(boardId))
  const loading = useBoardStore(state => state.isLoading)
  const error = useBoardStore(state => state.errorMessage)
  const archive = useArchiveState(boardId)
  if (loading) return { status: 'loading' as const, lists: [] }
  if (error) return { status: 'error' as const, lists: [] }
  if ((!isMockMode() && !archive.catalogReady) || !board || board.id !== boardId) {
    return { status: 'unavailable' as const, lists: [] }
  }
  return { status: 'ready' as const, lists: board.lists.map(list => ({
    ...list, id: isMockMode() ? mockDueDateId(list.id) : list.id,
  })) }
}
