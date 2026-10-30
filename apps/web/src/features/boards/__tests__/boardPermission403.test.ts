import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import * as apiModule from '../../../api'
import * as dataModeModule from '../../../dataMode'

describe('FE-009: Xử lý ApiError 403 phân quyền trong useBoardStore và API', () => {
  const TEST_WORKSPACE_ID = 'ws-test-403'

  beforeEach(() => {
    vi.restoreAllMocks()
    // Giả lập chế độ API thật (không dùng mock mode)
    vi.spyOn(dataModeModule, 'isMockMode').mockReturnValue(false)

    // Đặt phiên đăng nhập ban đầu
    useAuthStore.setState({
      user: {
        id: 'user-member-1',
        email: 'member@example.com',
        name: 'Member User',
      },
      token: 'valid-test-access-token',
      isAuthenticated: true,
    })


    // Reset board store
    useBoardStore.setState({
      boards: [
        {
          id: 'board-existing-1',
          name: 'Board Hiện Có',
          workspaceId: TEST_WORKSPACE_ID,
          role: 'Member',
          lists: [],
        },
      ],
      currentBoardId: null,
      isLoading: false,
      errorMessage: null,
      simulateSystemError: false,
    })
  })

  it('khi API trả 403 Forbidden lúc fetchBoards: hiển thị thông báo tiếng Việt, KHÔNG logout', async () => {
    // Giả lập API trả về 403 với payload mặc định 'Forbidden'
    vi.spyOn(apiModule, 'apiRequest').mockRejectedValueOnce(
      new ApiError('Forbidden', 403)
    )

    await useBoardStore.getState().fetchBoards(TEST_WORKSPACE_ID)

    const state = useBoardStore.getState()
    const authState = useAuthStore.getState()

    // 1. Nhận đúng thông báo tiếng Việt
    expect(state.errorMessage).toBe('Bạn không có quyền thực hiện thao tác này.')
    expect(state.isLoading).toBe(false)

    // 2. KHÔNG logout (giữ nguyên thông tin user và token)
    expect(authState.isAuthenticated).toBe(true)
    expect(authState.token).toBe('valid-test-access-token')
    expect(authState.user?.email).toBe('member@example.com')
  })

  it('khi API trả 403 lúc createBoard: không báo thành công giả, không thêm Board, KHÔNG logout', async () => {
    // Giả lập server từ chối tạo board vì không đủ quyền (403)
    vi.spyOn(apiModule, 'apiRequest').mockRejectedValueOnce(
      new ApiError('Forbidden', 403)
    )

    const result = await useBoardStore.getState().createBoard({
      workspaceId: TEST_WORKSPACE_ID,
      name: 'Board Không Có Quyền Tạo',
    })

    const state = useBoardStore.getState()
    const authState = useAuthStore.getState()

    // 1. KHÔNG báo thao tác thành công (success: false)
    expect(result.success).toBe(false)
    expect(result.board).toBeUndefined()
    expect(result.error).toBe('Bạn không có quyền thực hiện thao tác này.')

    // 2. State store không bị thêm board rác và không chuyển currentBoardId
    expect(state.boards).toHaveLength(1)
    expect(state.boards[0].id).toBe('board-existing-1')
    expect(state.currentBoardId).toBeNull()
    expect(state.errorMessage).toBe('Bạn không có quyền thực hiện thao tác này.')
    expect(state.isLoading).toBe(false)

    // 3. Người dùng vẫn giữ phiên (KHÔNG bị logout)
    expect(authState.isAuthenticated).toBe(true)
    expect(authState.user?.name).toBe('Member User')
  })


  it('khi API trả 403 với bất kỳ message nào: luôn chuẩn hóa thành thông báo phân quyền tiếng Việt', async () => {
    vi.spyOn(apiModule, 'apiRequest').mockRejectedValueOnce(
      new ApiError('Permission denied on resource', 403)
    )

    const result = await useBoardStore.getState().createBoard({
      workspaceId: TEST_WORKSPACE_ID,
      name: 'Board Khác',
    })

    const state = useBoardStore.getState()
    expect(result.success).toBe(false)
    expect(result.error).toBe('Bạn không có quyền thực hiện thao tác này.')
    expect(state.errorMessage).toBe('Bạn không có quyền thực hiện thao tác này.')
  })


  it('đối chiếu: khi API trả 401 Unauthorized thì người dùng BỊ logout theo đúng nghiệp vụ', async () => {
    // Với 401, handler onUnauthorized của apiRequest được gọi và xóa session
    vi.spyOn(apiModule, 'apiRequest').mockImplementationOnce(
      async (_path, _init, options) => {
        options?.onUnauthorized?.()
        throw new ApiError('Phiên làm việc hết hạn', 401)
      }
    )

    await useBoardStore.getState().fetchBoards(TEST_WORKSPACE_ID)

    const authState = useAuthStore.getState()
    // 401 làm phiên bị hủy
    expect(authState.isAuthenticated).toBe(false)
    expect(authState.user).toBeNull()
    expect(authState.token).toBeNull()
  })
})
