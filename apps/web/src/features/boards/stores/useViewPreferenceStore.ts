import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { ViewMode } from '../table/BoardViews'
import type { TableQuery } from '../table/tableApi'
import type { HiddenColumn } from '../table/tablePreferencesApi'

export interface BoardViewPreference {
  viewMode: ViewMode
  hiddenColumns: HiddenColumn[]
  tableQuery: TableQuery
}

export const DEFAULT_BOARD_VIEW_PREFERENCE: BoardViewPreference = {
  viewMode: 'kanban',
  hiddenColumns: [],
  tableQuery: {},
}

interface ViewPreferenceState {
  preferences: Record<string, BoardViewPreference>
  getPreference: (boardId: string) => BoardViewPreference
  setViewMode: (boardId: string, viewMode: ViewMode) => void
  setHiddenColumns: (boardId: string, hiddenColumns: HiddenColumn[]) => void
  setTableQuery: (boardId: string, queryPatch: Partial<TableQuery>) => void
  resetPreference: (boardId: string) => void
}

export function getCompositeKey(boardId: string, userId?: string | null): string {
  const resolvedUserId = userId ?? useAuthStore.getState().user?.id ?? 'anonymous'
  return `${resolvedUserId}:${boardId}`
}

const VALID_VIEW_MODES: ViewMode[] = ['kanban', 'table', 'list', 'calendar']

function sanitizePreference(pref?: Partial<BoardViewPreference>): BoardViewPreference {
  if (!pref) return { ...DEFAULT_BOARD_VIEW_PREFERENCE }

  const viewMode = pref.viewMode && VALID_VIEW_MODES.includes(pref.viewMode)
    ? pref.viewMode
    : DEFAULT_BOARD_VIEW_PREFERENCE.viewMode

  const hiddenColumns = Array.isArray(pref.hiddenColumns)
    ? pref.hiddenColumns.filter((col): col is HiddenColumn =>
        ['assignees', 'description', 'dueDate'].includes(col)
      )
    : []

  const tableQuery: TableQuery = pref.tableQuery && typeof pref.tableQuery === 'object'
    ? { ...pref.tableQuery }
    : {}

  return {
    viewMode,
    hiddenColumns,
    tableQuery,
  }
}

export const useViewPreferenceStore = create<ViewPreferenceState>()(
  persist(
    (set, get) => ({
      preferences: {},

      getPreference: (boardId: string) => {
        const key = getCompositeKey(boardId)
        const raw = get().preferences[key]
        return sanitizePreference(raw)
      },

      setViewMode: (boardId: string, viewMode: ViewMode) => {
        const key = getCompositeKey(boardId)
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          return {
            preferences: {
              ...state.preferences,
              [key]: { ...current, viewMode },
            },
          }
        })
      },

      setHiddenColumns: (boardId: string, hiddenColumns: HiddenColumn[]) => {
        const key = getCompositeKey(boardId)
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          return {
            preferences: {
              ...state.preferences,
              [key]: { ...current, hiddenColumns },
            },
          }
        })
      },

      setTableQuery: (boardId: string, queryPatch: Partial<TableQuery>) => {
        const key = getCompositeKey(boardId)
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          return {
            preferences: {
              ...state.preferences,
              [key]: {
                ...current,
                tableQuery: { ...current.tableQuery, ...queryPatch },
              },
            },
          }
        })
      },

      resetPreference: (boardId: string) => {
        const key = getCompositeKey(boardId)
        set((state) => {
          const next = { ...state.preferences }
          delete next[key]
          return { preferences: next }
        })
      },
    }),
    {
      name: 'flowboard:view-preferences',
      storage: createJSONStorage(() => localStorage),
      // On rehydrate / migration, sanitize the data safely
      onRehydrateStorage: () => (state) => {
        if (!state?.preferences) return
        try {
          const sanitized: Record<string, BoardViewPreference> = {}
          for (const [k, v] of Object.entries(state.preferences)) {
            sanitized[k] = sanitizePreference(v)
          }
          state.preferences = sanitized
        } catch {
          // If corrupted, fallback safely to empty record
          state.preferences = {}
        }
      },
    }
  )
)
