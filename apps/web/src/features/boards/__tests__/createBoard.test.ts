import { describe, it, expect, beforeEach } from 'vitest'
import { useBoardStore } from '../stores/useBoardStore'
import { createBoardSchema } from '../schemas/boardSchema'
import { BOARD_NAME_MAX_LENGTH, BOARD_ERROR_MESSAGES } from '../constants/board.constants'

describe('PBI-008: Tạo và cài đặt Board mới (Gherkin BDD Tests)', () => {
  const TEST_WORKSPACE_ID = 'ws-test-1'
  const ANOTHER_WORKSPACE_ID = 'ws-test-2'

  beforeEach(() => {
    // Reset state về dữ liệu kiểm thử sạch
    useBoardStore.setState({
      boards: [
        {
          id: 'board-existing-1',
          name: 'FlowBoard MVP',
          workspaceId: TEST_WORKSPACE_ID,
          role: 'Admin',
          lists: [],
        },
      ],
      currentBoardId: null,
      isLoading: false,
      errorMessage: null,
      simulateSystemError: false,
    })
  })

  // Scenario 1
  it('Scenario: Tạo một Board mới liên kết với Workspace và tự động gán quyền Admin', async () => {
    const store = useBoardStore.getState()
    const result = await store.createBoard({
      workspaceId: TEST_WORKSPACE_ID,
      name: 'Bảng Thiết Kế UI',
      description: 'Mô tả bảng thiết kế',
    })

    expect(result.success).toBe(true)
    expect(result.board).toBeDefined()
    expect(result.board?.name).toBe('Bảng Thiết Kế UI')
    expect(result.board?.workspaceId).toBe(TEST_WORKSPACE_ID)
    expect(result.board?.role).toBe('Admin') // Người dùng tự động được gán quyền Admin của Board này

    // Giao diện chuyển hướng vào bên trong bảng vừa tạo
    const updatedState = useBoardStore.getState()
    expect(updatedState.currentBoardId).toBe(result.board?.id)

    // Bảng mới nằm trong danh sách bảng của Workspace
    const workspaceBoards = updatedState.getBoardsByWorkspace(TEST_WORKSPACE_ID)
    expect(workspaceBoards).toHaveLength(2)
    expect(workspaceBoards[0].name).toBe('Bảng Thiết Kế UI')
  })

  // Edge Case 1
  it('Edge Case: Tạo Board thất bại do trùng tên trong cùng Workspace', async () => {
    const store = useBoardStore.getState()

    // Bảng "FlowBoard MVP" đã tồn tại trong TEST_WORKSPACE_ID
    const result = await store.createBoard({
      workspaceId: TEST_WORKSPACE_ID,
      name: 'FlowBoard MVP',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe(BOARD_ERROR_MESSAGES.DUPLICATE_NAME)
    expect(result.error).toBe('Tên bảng đã tồn tại trong Workspace này')

    const updatedState = useBoardStore.getState()
    expect(updatedState.errorMessage).toBe('Tên bảng đã tồn tại trong Workspace này')
    expect(updatedState.getBoardsByWorkspace(TEST_WORKSPACE_ID)).toHaveLength(1)
  })

  it('Edge Case 1b: Cho phép trùng tên nếu ở 2 Workspace khác nhau', async () => {
    const store = useBoardStore.getState()

    // Bảng "FlowBoard MVP" đã có trong TEST_WORKSPACE_ID, nhưng tạo ở ANOTHER_WORKSPACE_ID thì hợp lệ
    const result = await store.createBoard({
      workspaceId: ANOTHER_WORKSPACE_ID,
      name: 'FlowBoard MVP',
    })

    expect(result.success).toBe(true)
    expect(result.board?.workspaceId).toBe(ANOTHER_WORKSPACE_ID)
  })

  // Edge Case 2
  it('Edge Case: Tạo Board thất bại khi tên chỉ chứa khoảng trắng', async () => {
    const store = useBoardStore.getState()
    const result = await store.createBoard({
      workspaceId: TEST_WORKSPACE_ID,
      name: '   ',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe(BOARD_ERROR_MESSAGES.EMPTY_NAME)
    expect(result.error).toBe('Tên bảng không được để trống hoặc chỉ chứa khoảng trắng')

    // Zod schema cũng phải chặn đúng lỗi này
    const zodValidation = createBoardSchema.safeParse({
      name: '   ',
      workspaceId: TEST_WORKSPACE_ID,
    })
    expect(zodValidation.success).toBe(false)
    if (!zodValidation.success) {
      expect(zodValidation.error.issues[0].message).toBe(
        'Tên bảng không được để trống hoặc chỉ chứa khoảng trắng'
      )
    }
  })

  // Edge Case 3
  it('Edge Case: Tạo Board thất bại khi tên quá dài (> 100 ký tự)', async () => {
    const store = useBoardStore.getState()
    const tooLongName = 'a'.repeat(BOARD_NAME_MAX_LENGTH + 1)

    const result = await store.createBoard({
      workspaceId: TEST_WORKSPACE_ID,
      name: tooLongName,
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe(BOARD_ERROR_MESSAGES.NAME_TOO_LONG(BOARD_NAME_MAX_LENGTH))
    expect(result.error).toBe(`Tên bảng quá dài, tối đa ${BOARD_NAME_MAX_LENGTH} ký tự`)

    // Zod schema kiểm tra độ dài
    const zodValidation = createBoardSchema.safeParse({
      name: tooLongName,
      workspaceId: TEST_WORKSPACE_ID,
    })
    expect(zodValidation.success).toBe(false)
    if (!zodValidation.success) {
      expect(zodValidation.error.issues[0].message).toBe(
        `Tên bảng quá dài, tối đa ${BOARD_NAME_MAX_LENGTH} ký tự`
      )
    }
  })

  // Edge Case 4
  it('Edge Case: Xử lý lỗi hệ thống khi tạo Board mới (Lỗi 500)', async () => {
    const store = useBoardStore.getState()
    store.setSimulateSystemError(true)

    const result = await store.createBoard({
      workspaceId: TEST_WORKSPACE_ID,
      name: 'Board gặp lỗi',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe(BOARD_ERROR_MESSAGES.SYSTEM_ERROR)
    expect(result.error).toBe(
      'Đã xảy ra lỗi trong quá trình tạo bảng. Vui lòng thử lại sau.'
    )

    const updatedState = useBoardStore.getState()
    expect(updatedState.errorMessage).toBe(
      'Đã xảy ra lỗi trong quá trình tạo bảng. Vui lòng thử lại sau.'
    )
    expect(
      updatedState
        .getBoardsByWorkspace(TEST_WORKSPACE_ID)
        .some((b) => b.name === 'Board gặp lỗi')
    ).toBe(false)
  })
})

