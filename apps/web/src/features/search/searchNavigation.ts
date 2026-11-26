import { isMockMode } from '../../dataMode'
import type { SearchItem } from './searchSchema'

export function navigateSearchPath(path: string) {
  const target = new URL(path, window.location.origin)
  if (isMockMode()) target.searchParams.set('data', 'mock')
  window.history.pushState(null, '', `${target.pathname}${target.search}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
export function navigateSearchItem(item: SearchItem) {
  navigateSearchPath(`/boards/${encodeURIComponent(item.boardId)}${item.type === 'card' ? `?cardId=${encodeURIComponent(item.id)}` : ''}`)
}
