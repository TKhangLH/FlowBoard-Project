// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  useViewPreferenceStore,
  DEFAULT_BOARD_VIEW_PREFERENCE,
  getCompositeKey,
} from './useViewPreferenceStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { ViewMode } from '../table/BoardViews'
import type { HiddenColumn } from '../table/tablePreferencesApi'
import type { TableQuery } from '../table/tableApi'

describe('useViewPreferenceStore (PBI-032: Lưu trạng thái cấu hình View)', () => {
  beforeEach(() => {
    localStorage.clear()
    useViewPreferenceStore.setState({ preferences: {} })
    useAuthStore.setState({ user: null, isAuthenticated: false })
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
})
