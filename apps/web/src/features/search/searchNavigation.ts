import { isMockMode } from '../../dataMode'
import { pushLocation } from '../../shared/navigation'
import type { SearchItem } from './searchSchema'

export function navigateSearchPath(path: string) {
  const target = new URL(path, window.location.origin)
  if (isMockMode()) target.searchParams.set('data', 'mock')
  pushLocation(`${target.pathname}${target.search}`)
}
export function navigateSearchItem(item: SearchItem) {
  navigateSearchPath(`/boards/${encodeURIComponent(item.boardId)}${item.type === 'card' ? `?cardId=${encodeURIComponent(item.id)}` : ''}`)
}
