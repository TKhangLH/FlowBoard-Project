import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { apiSessionRevision, subscribeApiSession } from '../auth/apiSession'
import { BoardViewCacheContext, createBoardViewCache } from './boardViewCacheState'

export function BoardViewCacheProvider({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribeApiSession, apiSessionRevision, apiSessionRevision)
  const cache = useMemo(() => createBoardViewCache(session), [session])
  return <BoardViewCacheContext.Provider value={cache}>{children}</BoardViewCacheContext.Provider>
}
