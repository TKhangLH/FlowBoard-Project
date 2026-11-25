// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  useViewPreferenceStore,
  DEFAULT_BOARD_VIEW_PREFERENCE,
  getCompositeKey,
  clearDebounceTimers,
} from './useViewPreferenceStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { boardViewConfigApi } from '../api/boardViewConfigApi'
import type { ViewMode } from '../table/BoardViews'
import type { HiddenColumn } from '../table/tablePreferencesApi'
import type { TableQuery } from '../table/tableApi'

describe('useViewPreferenceStore (PBI-032: Lưu trạng thái cấu hình View)', () => {
  beforeEach(() => {
    localStorage.clear()
    clearDebounceTimers()
    useViewPreferenceStore.setState({ preferences: {} })
    useAuthStore.setState({ user: null, isAuthenticated: false })
  })

  afterEach(() => {
    clearDebounceTimers()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('trả về cấu hình mặc định khi chưa có dữ liệu tùy chỉnh', () => {
    const pref = useViewPreferenceStore.getState().getPreference('board-default')
    expect(pref).toEqual(DEFAULT_BOARD_VIEW_PREFERENCE)
    expect(pref.viewMode).toBe('kanban')
    expect(pref.hiddenColumns).toEqual([])
    expect(pref.tableQuery).toEqual({})
  })

  it('lưu và duy trì ViewMode khi người dùng thay đổi chế độ xem', () => {
    const { setViewMode, getPreference } = useViewPreferenceStore.getState()
    setViewMode('board-1', 'table')

    expect(getPreference('board-1').viewMode).toBe('table')

    setViewMode('board-1', 'calendar')
    expect(getPreference('board-1').viewMode).toBe('calendar')
  })

  it('lưu và duy trì tùy chọn ẩn/hiện cột trong Table View', () => {
    const { setHiddenColumns, getPreference } = useViewPreferenceStore.getState()
    setHiddenColumns('board-1', ['assignees', 'dueDate'])

    const pref = getPreference('board-1')
    expect(pref.hiddenColumns).toEqual(['assignees', 'dueDate'])
  })

  it('lưu và duy trì cài đặt sắp xếp, lọc và gom nhóm', () => {
    const { setTableQuery, getPreference } = useViewPreferenceStore.getState()
    setTableQuery('board-1', {
      sortBy: 'dueDate',
      sortDirection: 'asc',
      groupBy: 'list',
      assigneeId: 'user-123',
    })

    const pref = getPreference('board-1')
    expect(pref.tableQuery.sortBy).toBe('dueDate')
    expect(pref.tableQuery.sortDirection).toBe('asc')
    expect(pref.tableQuery.groupBy).toBe('list')
    expect(pref.tableQuery.assigneeId).toBe('user-123')
  })

  it('đảm bảo cô lập cấu hình riêng biệt giữa các Board khác nhau', () => {
    const { setViewMode, setHiddenColumns, getPreference } = useViewPreferenceStore.getState()

    // Board A chọn Table và ẩn assignees
    setViewMode('board-A', 'table')
    setHiddenColumns('board-A', ['assignees'])

    // Board B chọn Calendar và không ẩn cột
    setViewMode('board-B', 'calendar')
    setHiddenColumns('board-B', [])

    // Kiểm tra Board A không bị ảnh hưởng bởi Board B
    expect(getPreference('board-A').viewMode).toBe('table')
    expect(getPreference('board-A').hiddenColumns).toEqual(['assignees'])

    // Kiểm tra Board B
    expect(getPreference('board-B').viewMode).toBe('calendar')
    expect(getPreference('board-B').hiddenColumns).toEqual([])
  })

  it('đảm bảo cô lập cấu hình riêng biệt giữa các Người dùng khác nhau trên cùng 1 Board', () => {
    // User A đăng nhập
    useAuthStore.setState({
      user: { id: 'user-A', email: 'usera@example.com', name: 'User A' },
      isAuthenticated: true,
    })
    useViewPreferenceStore.getState().setViewMode('board-1', 'table')
    expect(useViewPreferenceStore.getState().getPreference('board-1').viewMode).toBe('table')

    // User B đăng nhập (trên cùng board-1)
    useAuthStore.setState({
      user: { id: 'user-B', email: 'userb@example.com', name: 'User B' },
      isAuthenticated: true,
    })
    // User B chưa tùy biến nên phải nhận default
    expect(useViewPreferenceStore.getState().getPreference('board-1').viewMode).toBe('kanban')

    // User B đặt chế độ List
    useViewPreferenceStore.getState().setViewMode('board-1', 'list')
    expect(useViewPreferenceStore.getState().getPreference('board-1').viewMode).toBe('list')

    // User A quay lại -> vẫn giữ Table
    useAuthStore.setState({
      user: { id: 'user-A', email: 'usera@example.com', name: 'User A' },
      isAuthenticated: true,
    })
    expect(useViewPreferenceStore.getState().getPreference('board-1').viewMode).toBe('table')
  })

  it('đặt lại cài đặt View về mặc định (Reset) và không làm ảnh hưởng Board khác', () => {
    const { setViewMode, setHiddenColumns, setTableQuery, resetPreference, getPreference } =
      useViewPreferenceStore.getState()

    // Cài đặt cho board-1 và board-2
    setViewMode('board-1', 'table')
    setHiddenColumns('board-1', ['description'])
    setTableQuery('board-1', { groupBy: 'list' })

    setViewMode('board-2', 'list')

    // Reset board-1
    resetPreference('board-1')

    // board-1 trở về mặc định
    expect(getPreference('board-1')).toEqual(DEFAULT_BOARD_VIEW_PREFERENCE)

    // board-2 vẫn giữ nguyên cài đặt
    expect(getPreference('board-2').viewMode).toBe('list')
  })

  it('tự phục hồi (self-healing) an toàn khi dữ liệu cấu hình bị hỏng hoặc sai schema', () => {
    const key = getCompositeKey('board-corrupt')
    // Giả lập lưu dữ liệu sai kiểu
    useViewPreferenceStore.setState({
      preferences: {
        [key]: {
          viewMode: 'INVALID_VIEW_MODE' as unknown as ViewMode,
          hiddenColumns: 'not-an-array' as unknown as HiddenColumn[],
          tableQuery: 'invalid-query' as unknown as TableQuery,
        },
      },
    })

    const pref = useViewPreferenceStore.getState().getPreference('board-corrupt')
    expect(pref.viewMode).toBe('kanban')
    expect(pref.hiddenColumns).toEqual([])
    expect(pref.tableQuery).toEqual({})
  })

  it('tự phục hồi khi localStorage chứa JSON vỡ cú pháp', () => {
    localStorage.setItem('flowboard:view-preferences', '{ broken_json: true,,,')
    const pref = useViewPreferenceStore.getState().getPreference('board-broken-json')
    expect(pref).toEqual(DEFAULT_BOARD_VIEW_PREFERENCE)
  })

  it('tương thích ngược khi dữ liệu cũ thiếu trường tableQuery hoặc hiddenColumns', () => {
    const key = getCompositeKey('board-old')
    useViewPreferenceStore.setState({
      preferences: {
        [key]: {
          viewMode: 'list',
        } as unknown as typeof DEFAULT_BOARD_VIEW_PREFERENCE,
      },
    })

    const pref = useViewPreferenceStore.getState().getPreference('board-old')
    expect(pref.viewMode).toBe('list')
    expect(pref.hiddenColumns).toEqual([])
    expect(pref.tableQuery).toEqual({})
  })

  it('xử lý chính xác khi cập nhật cấu hình liên tiếp (rapid updates)', () => {
    const { setViewMode, setHiddenColumns, setTableQuery, getPreference } =
      useViewPreferenceStore.getState()

    setViewMode('board-rapid', 'table')
    setHiddenColumns('board-rapid', ['assignees'])
    setTableQuery('board-rapid', { sortBy: 'title', sortDirection: 'desc' })
    setHiddenColumns('board-rapid', ['assignees', 'dueDate'])

    const pref = getPreference('board-rapid')
    expect(pref.viewMode).toBe('table')
    expect(pref.hiddenColumns).toEqual(['assignees', 'dueDate'])
    expect(pref.tableQuery.sortBy).toBe('title')
    expect(pref.tableQuery.sortDirection).toBe('desc')
  })

  describe('Đồng bộ Đa thiết bị (Offline-First / Cache-Aside & Debounce Sync)', () => {
    it('Kịch bản 1: Giả lập người dùng đăng nhập trên máy mới (LocalStorage hoàn toàn rỗng): Hệ thống tự fetch từ Database và hiển thị đúng cấu hình', async () => {
      const boardId = 'board-new-device'
      // Giả lập máy mới: chưa có cấu hình cho board này trong state hay storage
      expect(useViewPreferenceStore.getState().preferences[getCompositeKey(boardId)]).toBeUndefined()

      // Giả lập DB có dữ liệu cấu hình đã lưu trước đó từ thiết bị khác
      vi.spyOn(boardViewConfigApi, 'fetchViewConfigs').mockResolvedValueOnce([
        {
          id: 'cfg-1',
          userId: 'user-1',
          boardId,
          viewTypeId: 'table',
          settings: {
            hiddenColumns: ['dueDate'],
            tableQuery: { sortBy: 'priority', sortDirection: 'desc' },
          },
          isLastActive: true,
          updatedAt: '2026-11-25T01:00:00.000Z',
        },
      ])

      // Trước khi sync, local trả về default
      expect(useViewPreferenceStore.getState().getPreference(boardId).viewMode).toBe('kanban')

      // Thực hiện background sync
      await useViewPreferenceStore.getState().syncWithServer(boardId)

      // Sau khi sync: hệ thống tự động hydrate từ DB vào LocalStorage & Zustand Store
      const pref = useViewPreferenceStore.getState().getPreference(boardId)
      expect(pref.viewMode).toBe('table')
      expect(pref.hiddenColumns).toEqual(['dueDate'])
      expect(pref.tableQuery.sortBy).toBe('priority')
      expect(pref.tableQuery.sortDirection).toBe('desc')
    })

    it('Kịch bản 2: Người dùng tùy biến trên Table View và chuyển sang List View: Cấu hình của cả 2 view được lưu tách biệt và không bị ghi đè lẫn nhau', () => {
      const { setViewMode, setHiddenColumns, setTableQuery, setViewSettings, getViewSettings } =
        useViewPreferenceStore.getState()
      const boardId = 'board-multi-view'

      // 1. Tùy biến Table View
      setViewMode(boardId, 'table')
      setHiddenColumns(boardId, ['assignees', 'description'])
      setTableQuery(boardId, { sortBy: 'dueDate', sortDirection: 'asc' })

      // 2. Tùy biến List View
      setViewSettings(boardId, 'list', {
        groupBy: 'assignee',
        sortBy: 'priority',
        sortDirection: 'desc',
      })
      setViewMode(boardId, 'list')

      // 3. Kiểm tra tính độc lập và tách biệt
      const tableConfig = getViewSettings(boardId, 'table')
      const listConfig = getViewSettings(boardId, 'list')

      // Table View giữ nguyên cấu hình của bảng
      expect(tableConfig.hiddenColumns).toEqual(['assignees', 'description'])
      expect(tableConfig.tableQuery?.sortBy).toBe('dueDate')
      expect(tableConfig.tableQuery?.sortDirection).toBe('asc')

      // List View giữ nguyên cấu hình của danh sách
      expect(listConfig.groupBy).toBe('assignee')
      expect(listConfig.sortBy).toBe('priority')
      expect(listConfig.sortDirection).toBe('desc')

      // ViewMode hiện tại là list
      expect(useViewPreferenceStore.getState().getPreference(boardId).viewMode).toBe('list')
    })

    it('Kịch bản 3: Xóa cấu hình của một view (Reset to default) thành công', async () => {
      const boardId = 'board-reset-view'
      const { setViewMode, setHiddenColumns, resetViewConfig, getPreference, getViewSettings } =
        useViewPreferenceStore.getState()

      const deleteSpy = vi.spyOn(boardViewConfigApi, 'deleteViewConfig').mockResolvedValueOnce(true)

      // Thiết lập cấu hình Table View
      setViewMode(boardId, 'table')
      setHiddenColumns(boardId, ['assignees'])
      expect(getPreference(boardId).hiddenColumns).toEqual(['assignees'])

      // Xóa cấu hình của riêng Table View
      await resetViewConfig(boardId, 'table')

      // Gọi API xóa trên máy chủ
      expect(deleteSpy).toHaveBeenCalledWith(boardId, 'table')

      // Cấu hình Table View trở về mặc định
      expect(getPreference(boardId).hiddenColumns).toEqual([])
      expect(getViewSettings(boardId, 'table').hiddenColumns).toEqual([])
    })

    it('Kịch bản 4: Optimistic Update phản hồi ngay lập tức 0ms và Debounce Server Sync 400ms chống spam click', async () => {
      vi.useFakeTimers()
      const saveSpy = vi.spyOn(boardViewConfigApi, 'saveViewConfig').mockResolvedValue(null)
      const boardId = 'board-optimistic'
      const { setViewMode, getPreference } = useViewPreferenceStore.getState()

      // Thay đổi liên tục 3 lần: table -> list -> calendar
      setViewMode(boardId, 'table')
      setViewMode(boardId, 'list')
      setViewMode(boardId, 'calendar')

      // Optimistic update: Giao diện phản hồi ngay lập tức trong 0ms
      expect(getPreference(boardId).viewMode).toBe('calendar')

      // Server API chưa hề được gọi ngay lập tức do cơ chế Debounce 400ms
      expect(saveSpy).not.toHaveBeenCalled()

      // Chưa đủ 400ms (ở mốc 300ms) -> vẫn chưa gửi API
      vi.advanceTimersByTime(300)
      expect(saveSpy).not.toHaveBeenCalled()

      // Đủ 400ms -> Debounce kích hoạt gửi API đồng bộ lên server
      vi.advanceTimersByTime(100)
      expect(saveSpy).toHaveBeenCalledTimes(1)
      expect(saveSpy).toHaveBeenCalledWith(
        boardId,
        'calendar',
        expect.objectContaining({
          isLastActive: true,
        }),
      )
    })
  })
})
