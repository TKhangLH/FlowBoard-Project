import { useCallback } from 'react'
import { useBoardViewCache } from '../boardViewCacheState'
import { useCardResource } from '../useCardResource'
import { getCardActivities } from './activityApi'

export function useCardActivity(cardId: string, revision: number, enabled = true) {
  const cache = useBoardViewCache()?.activities
  const read = useCallback((signal: AbortSignal) => getCardActivities(cardId, signal), [cardId])
  return useCardResource(cache, cardId, read, revision, enabled)
}
