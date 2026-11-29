import { createContext, useContext } from 'react'
import { apiSessionRevision } from '../auth/apiSession'
import type { TableCard } from './table/tableApi'
import type { HiddenColumn } from './table/tablePreferencesApi'
import type { Board } from './types/board.types'
import type { CardResource } from './useCardResource'
import type { CardCommentDto } from './comments/comment'
import type { ChecklistDto } from './checklists/checklist'
import type { ActivityLogDto } from './activity/activityApi'

export const BOARD_DATA_FRESH_MS = 30_000

interface Cached<T> {
  data: T
  savedAt: number
}

interface CardSource {
  lists: Board['lists'] | undefined
  labels: Board['labels'] | undefined
  archiveRevision: number
}

interface TableRows extends CardSource {
  cards: TableCard[]
  nextOffset: number | null
}

interface CalendarRows extends CardSource {
  cards: TableCard[]
  unscheduled: TableCard[]
}

function createCache<T>(session: number) {
  const entries = new Map<string, Cached<T>>()
  return {
    read: (key: string) => session === apiSessionRevision() ? entries.get(key) : undefined,
    write(key: string, data: T, savedAt = Date.now()) {
      if (session !== apiSessionRevision()) return
      entries.delete(key)
      entries.set(key, { data, savedAt })
      if (entries.size > 24) entries.delete(entries.keys().next().value!)
    },
    remove: (key: string) => entries.delete(key),
  }
}

export function isFresh(entry: Cached<unknown> | undefined) {
  return !!entry && Date.now() - entry.savedAt < BOARD_DATA_FRESH_MS
}

export function isCurrentSource(cached: CardSource, board: Board | undefined, archiveRevision: number) {
  return cached.lists === board?.lists && cached.labels === board?.labels && cached.archiveRevision === archiveRevision
}

export function createBoardViewCache(session: number) {
  return {
    table: createCache<TableRows>(session),
    columns: createCache<HiddenColumn[]>(session),
    calendar: createCache<CalendarRows>(session),
    labels: createCache<true>(session),
    checklists: createCache<CardResource<ChecklistDto>>(session),
    comments: createCache<CardResource<CardCommentDto>>(session),
    activities: createCache<CardResource<ActivityLogDto>>(session),
  }
}

export const BoardViewCacheContext = createContext<ReturnType<typeof createBoardViewCache> | null>(null)

export const useBoardViewCache = () => useContext(BoardViewCacheContext)
