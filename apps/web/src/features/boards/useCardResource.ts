import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError } from '../../api'
import { apiSessionRevision, subscribeApiSession } from '../auth/apiSession'
import { BOARD_DATA_FRESH_MS } from './boardViewCacheState'

type Read<T> = (signal: AbortSignal) => Promise<T[]>
type Snapshot<T> = { data?: T[]; error?: unknown }
type ResourceCache<T> = {
  read(key: string): { data: CardResource<T> } | undefined
  write(key: string, data: CardResource<T>): void
}

export function useCardSession() {
  return useSyncExternalStore(subscribeApiSession, apiSessionRevision, apiSessionRevision)
}

function createCardResource<T>(session: number) {
  let snapshot: Snapshot<T> = {}
  let savedAt: number | undefined
  let pending: AbortController | undefined
  let activeRead: Read<T> | undefined
  let refreshQueued = false
  const listeners = new Set<() => void>()
  const publish = (next: Snapshot<T>) => {
    snapshot = next
    listeners.forEach(listener => listener())
  }
  const cancel = () => {
    pending?.abort()
    pending = undefined
  }
  const invalidate = () => {
    savedAt = undefined
    refreshQueued = false
    cancel()
  }

  return {
    snapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    cancel,
    invalidate,
    refreshAfterEvent() {
      savedAt = undefined
      if (!listeners.size || !activeRead) return
      if (pending) refreshQueued = true
      else void this.load(activeRead)
    },
    async load(read: Read<T>, force = false) {
      activeRead = read
      if (session !== apiSessionRevision() || pending) return
      if (!force && savedAt !== undefined && Date.now() - savedAt < BOARD_DATA_FRESH_MS) return
      const controller = new AbortController()
      pending = controller
      if (snapshot.error) publish({ data: snapshot.data })
      const current = () => pending === controller && session === apiSessionRevision()
      try {
        const data = await read(controller.signal)
        if (current() && !refreshQueued) {
          savedAt = Date.now()
          publish({ data })
        }
      } catch (error) {
        if (current() && !refreshQueued) {
          const inaccessible = error instanceof ApiError && [401, 403, 404].includes(error.status)
          savedAt = undefined
          publish({ data: inaccessible ? undefined : snapshot.data, error: error ?? new Error('Không thể tải dữ liệu.') })
        }
      } finally {
        if (pending === controller) {
          pending = undefined
          if (refreshQueued) {
            refreshQueued = false
            savedAt = undefined
            if (listeners.size) void this.load(read)
          }
        }
      }
    },
    update(change: (items: T[]) => T[]) {
      if (session !== apiSessionRevision() || !snapshot.data) return
      const revalidate = refreshQueued || (pending && savedAt === undefined)
      cancel()
      publish({ data: change(snapshot.data) })
      refreshQueued = false
      if (revalidate && activeRead && listeners.size) void this.load(activeRead, true)
    },
  }
}

export type CardResource<T> = ReturnType<typeof createCardResource<T>>

export function useCardResource<T>(cache: ResourceCache<T> | undefined, key: string, read: Read<T>, revision = 0, enabled = true) {
  const [resource] = useState(() => cache?.read(key)?.data ?? createCardResource<T>(apiSessionRevision()))
  const state = useSyncExternalStore(resource.subscribe, resource.snapshot, resource.snapshot)
  const previousRevision = useRef(revision)
  useEffect(() => {
    if (!enabled) return
    cache?.write(key, resource)
    void resource.load(read)
    return () => { if (!cache) resource.cancel() }
  }, [cache, enabled, key, read, resource])

  useEffect(() => {
    if (previousRevision.current === revision) return
    previousRevision.current = revision
    resource.invalidate()
    if (enabled) void resource.load(read, true)
  }, [enabled, read, resource, revision])

  return { ...state, loading: state.data === undefined && state.error === undefined,
    reload: () => { void resource.load(read, true) }, update: resource.update }
}
