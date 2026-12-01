import { apiSessionRevision } from '../../auth/apiSession'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { ViewMode } from '../table/BoardViews'
import type { TableQuery } from '../table/tableApi'
import type { HiddenColumn } from '../table/tablePreferencesApi'
import { boardViewConfigApi } from '../api/boardViewConfigApi'

export interface ViewSettings {
  hiddenColumns?: HiddenColumn[]
  tableQuery?: TableQuery
  sortBy?: string
  sortDirection?: 'asc' | 'desc'
  groupBy?: string
  filter?: Record<string, unknown>
  [key: string]: unknown
}

export interface BoardViewPreference {
  viewMode: ViewMode
  hiddenColumns: HiddenColumn[]
  tableQuery: TableQuery
  updatedAt?: string
  remoteVersion?: number
  viewConfigs?: Partial<Record<ViewMode, ViewSettings>>
}

export const DEFAULT_BOARD_VIEW_PREFERENCE: BoardViewPreference = {
  viewMode: 'kanban',
  hiddenColumns: [],
  tableQuery: {},
  updatedAt: undefined,
  viewConfigs: {},
}

const DEBOUNCE_DELAY_MS = 400
const viewReads = new Map<string, number>()
const activeDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>()

export function clearDebounceTimers() {
  for (const timer of activeDebounceTimers.values()) {
    clearTimeout(timer)
  }
  activeDebounceTimers.clear()
}

interface ViewPreferenceState {
  preferences: Record<string, BoardViewPreference>
  getPreference: (boardId: string) => BoardViewPreference
  setViewMode: (boardId: string, viewMode: ViewMode) => void
  setHiddenColumns: (boardId: string, hiddenColumns: HiddenColumn[]) => void
  setTableQuery: (boardId: string, queryPatch: Partial<TableQuery>) => void
  setViewSettings: (boardId: string, viewMode: ViewMode, patch: Partial<ViewSettings>) => void
  getViewSettings: (boardId: string, viewMode: ViewMode) => ViewSettings
  resetPreference: (boardId: string) => void
  resetViewConfig: (boardId: string, viewTypeId: ViewMode) => Promise<void>
  syncWithServer: (boardId: string, remote?: boolean) => Promise<void>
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
        ['assignees', 'description', 'dueDate'].includes(col),
      )
    : []

  const tableQuery: TableQuery = pref.tableQuery && typeof pref.tableQuery === 'object'
    ? { ...pref.tableQuery }
    : {}

  const viewConfigs: Partial<Record<ViewMode, ViewSettings>> = {}
  if (pref.viewConfigs && typeof pref.viewConfigs === 'object') {
    for (const mode of VALID_VIEW_MODES) {
      if (pref.viewConfigs[mode] && typeof pref.viewConfigs[mode] === 'object') {
        viewConfigs[mode] = { ...pref.viewConfigs[mode] }
      }
    }
  }

  return {
    viewMode,
    hiddenColumns,
    tableQuery,
    updatedAt: typeof pref.updatedAt === 'string' ? pref.updatedAt : undefined,
    remoteVersion: pref.remoteVersion,
    viewConfigs,
  }
}

function scheduleServerSync(
  boardId: string,
  viewTypeId: ViewMode,
  getPref: () => BoardViewPreference,
) {
  const boardKey = getCompositeKey(boardId)
  const existingTimer = activeDebounceTimers.get(boardKey)
  if (existingTimer) {
    clearTimeout(existingTimer)
  }

  const session = apiSessionRevision()
  const timer = setTimeout(() => {
    activeDebounceTimers.delete(boardKey)
    if (session !== apiSessionRevision()) return
    const current = getPref()
    const targetView = viewTypeId === 'table' && current.viewMode !== 'table' ? 'table' : current.viewMode
    const settings = { ...(current.viewConfigs?.[targetView] ?? (
      targetView === 'table'
        ? { hiddenColumns: current.hiddenColumns, tableQuery: current.tableQuery }
        : {}
    )) }
    if (targetView === 'table') delete settings.hiddenColumns
    const isLastActive = current.viewMode === targetView

    void boardViewConfigApi.saveViewConfig(boardId, targetView, {
      settings,
      isLastActive,
    })
  }, DEBOUNCE_DELAY_MS)

  activeDebounceTimers.set(boardKey, timer)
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
        const now = new Date().toISOString()
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          return {
            preferences: {
              ...state.preferences,
              [key]: {
                ...current,
                viewMode,
                updatedAt: now,
              },
            },
          }
        })
        scheduleServerSync(boardId, viewMode, () => get().getPreference(boardId))
      },

      setHiddenColumns: (boardId: string, hiddenColumns: HiddenColumn[]) => {
        const key = getCompositeKey(boardId)
        const now = new Date().toISOString()
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          const tableConfig = {
            ...(current.viewConfigs?.table ?? {}),
            hiddenColumns,
          }
          return {
            preferences: {
              ...state.preferences,
              [key]: {
                ...current,
                hiddenColumns,
                viewConfigs: {
                  ...current.viewConfigs,
                  table: tableConfig,
                },
                updatedAt: now,
              },
            },
          }
        })
        scheduleServerSync(boardId, 'table', () => get().getPreference(boardId))
      },

      setTableQuery: (boardId: string, queryPatch: Partial<TableQuery>) => {
        const key = getCompositeKey(boardId)
        const now = new Date().toISOString()
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          const newTableQuery = { ...current.tableQuery, ...queryPatch }
          const tableConfig = {
            ...(current.viewConfigs?.table ?? {}),
            tableQuery: newTableQuery,
            ...queryPatch,
          }
          return {
            preferences: {
              ...state.preferences,
              [key]: {
                ...current,
                tableQuery: newTableQuery,
                viewConfigs: {
                  ...current.viewConfigs,
                  table: tableConfig,
                },
                updatedAt: now,
              },
            },
          }
        })
        scheduleServerSync(boardId, 'table', () => get().getPreference(boardId))
      },

      setViewSettings: (boardId: string, viewMode: ViewMode, patch: Partial<ViewSettings>) => {
        const key = getCompositeKey(boardId)
        const now = new Date().toISOString()
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          const existingViewSettings = current.viewConfigs?.[viewMode] ?? {}
          const merged = { ...existingViewSettings, ...patch }
          const nextViewConfigs = {
            ...current.viewConfigs,
            [viewMode]: merged,
          }

          let extraPatch: Partial<BoardViewPreference> = {}
          if (viewMode === 'table') {
            if (Array.isArray(merged.hiddenColumns)) {
              extraPatch.hiddenColumns = merged.hiddenColumns
            }
            if (merged.tableQuery) {
              extraPatch.tableQuery = merged.tableQuery
            }
          }

          return {
            preferences: {
              ...state.preferences,
              [key]: {
                ...current,
                ...extraPatch,
                viewConfigs: nextViewConfigs,
                updatedAt: now,
              },
            },
          }
        })
        scheduleServerSync(boardId, viewMode, () => get().getPreference(boardId))
      },

      getViewSettings: (boardId: string, viewMode: ViewMode): ViewSettings => {
        const pref = get().getPreference(boardId)
        if (pref.viewConfigs?.[viewMode]) {
          return { ...pref.viewConfigs[viewMode] }
        }
        if (viewMode === 'table') {
          return {
            hiddenColumns: pref.hiddenColumns,
            tableQuery: pref.tableQuery,
          }
        }
        return {}
      },

      resetPreference: (boardId: string) => {
        const key = getCompositeKey(boardId)
        const timer = activeDebounceTimers.get(key)
        if (timer) {
          clearTimeout(timer)
          activeDebounceTimers.delete(key)
        }
        set((state) => {
          const next = { ...state.preferences }
          delete next[key]
          return { preferences: next }
        })
      },

      resetViewConfig: async (boardId: string, viewTypeId: ViewMode) => {
        const key = getCompositeKey(boardId)
        const timer = activeDebounceTimers.get(key)
        if (timer) {
          clearTimeout(timer)
          activeDebounceTimers.delete(key)
        }
        const now = new Date().toISOString()
        set((state) => {
          const current = sanitizePreference(state.preferences[key])
          const nextViewConfigs = { ...current.viewConfigs }
          delete nextViewConfigs[viewTypeId]

          let nextHiddenColumns = current.hiddenColumns
          let nextTableQuery = current.tableQuery
          if (viewTypeId === 'table') {
            nextHiddenColumns = []
            nextTableQuery = {}
          }

          return {
            preferences: {
              ...state.preferences,
              [key]: {
                ...current,
                hiddenColumns: nextHiddenColumns,
                tableQuery: nextTableQuery,
                viewConfigs: nextViewConfigs,
                updatedAt: now,
              },
            },
          }
        })

        await boardViewConfigApi.deleteViewConfig(boardId, viewTypeId)
      },

      syncWithServer: async (boardId: string, remote = false) => {
        const key = getCompositeKey(boardId)
        const session = apiSessionRevision()
        const before = get().preferences[key]
        const request = (viewReads.get(key) ?? 0) + 1
        viewReads.set(key, request)
        if (remote && activeDebounceTimers.has(key)) return
        const serverConfigs = await boardViewConfigApi.fetchViewConfigs(boardId)
        if (session !== apiSessionRevision() || viewReads.get(key) !== request || get().preferences[key] !== before) return
        if (!Array.isArray(serverConfigs) || (!remote && serverConfigs.length === 0)) return

        const activeServer = serverConfigs.find((c) => c.isLastActive)
        const latestServerTime = Math.max(
          0, ...serverConfigs.map((c) => {
            const timeVal = new Date(c.updatedAt).getTime()
            return Number.isNaN(timeVal) ? 0 : timeVal
          }),
        )

        const currentLocal = get().preferences[key]
        const currentLocalTime = currentLocal?.updatedAt
          ? new Date(currentLocal.updatedAt).getTime()
          : 0

        // Nếu máy mới (chưa có local) hoặc DB có dữ liệu mới hơn:
        if (remote || !currentLocal || !currentLocal.updatedAt || latestServerTime > currentLocalTime) {
          const viewConfigs: Partial<Record<ViewMode, ViewSettings>> = {}
          for (const item of serverConfigs) {
            viewConfigs[item.viewTypeId] = item.settings
          }

          const tableConfig = viewConfigs.table
          const hiddenColumns = Array.isArray(tableConfig?.hiddenColumns)
            ? (tableConfig.hiddenColumns as HiddenColumn[])
            : (remote ? [] : currentLocal?.hiddenColumns ?? [])

          const tableQuery = (tableConfig?.tableQuery as TableQuery) ?? (remote ? {} : currentLocal?.tableQuery ?? {})

          const resolvedViewMode: ViewMode = activeServer?.viewTypeId ?? (remote ? 'kanban' : currentLocal?.viewMode ?? 'kanban')

          set((state) => ({
            preferences: {
              ...state.preferences,
              [key]: {
                viewMode: resolvedViewMode,
                hiddenColumns,
                tableQuery,
                viewConfigs,
                updatedAt: new Date(latestServerTime).toISOString(),
                remoteVersion: remote ? (currentLocal?.remoteVersion ?? 0) + 1 : currentLocal?.remoteVersion,
              },
            },
          }))
        }
      },
    }),
    {
      name: 'flowboard:view-preferences',
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        if (!state?.preferences) return
        try {
          const sanitized: Record<string, BoardViewPreference> = {}
          for (const [k, v] of Object.entries(state.preferences)) {
            sanitized[k] = sanitizePreference(v)
          }
          state.preferences = sanitized
        } catch {
          state.preferences = {}
        }
      },
    },
  ),
)

useViewPreferenceStore.subscribe((state) => {
  if (!state.preferences || Object.keys(state.preferences).length === 0) {
    clearDebounceTimers()
  }
})
