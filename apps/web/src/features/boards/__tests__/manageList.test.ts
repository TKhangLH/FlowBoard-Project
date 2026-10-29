import { describe, it, expect, beforeEach } from 'vitest'
import { useBoardStore } from '../stores/useBoardStore'
import {
  LIST_ERROR_MESSAGES,
  LIST_NAME_MAX_LENGTH,
  MAX_LISTS_PER_BOARD,
} from '../constants/board.constants'

describe('PBI-010: Quản lý List (Cột trạng thái) - Gherkin BDD Tests', () => {
  const TEST_WORKSPACE_ID = 'ws-test-1'
  const TEST_BOARD_ID = 'board-test-1'

  beforeEach(() => {
    // Reset Zustand store về trạng thái chuẩn trước mỗi test
    useBoardStore.setState({
      boards: [
        {
          id: TEST_BOARD_ID,
          name: 'FlowBoard MVP',
          workspaceId: TEST_WORKSPACE_ID,
          role: 'Admin',
          lists: [
            {
              id: 'list-1',
              title: 'Cần làm',
              cards: [],
            },
            {
              id: 'list-2',
              title: 'Đang thực hiện',
              cards: [
                {
                  id: 'card-1',
                  title: 'Thẻ công việc 1',
                },
                {
                  id: 'card-2',
                  title: 'Thẻ công việc 2',
                },
              ],
            },
          ],
        },
      ],
      currentBoardId: TEST_BOARD_ID,
      isLoading: false,
      errorMessage: null,
      simulateListError: false,
    })
  })

  // Scenario 1
  it('Scenario: Thêm các List (cột) trạng thái vào Board theo đúng thứ tự', async () => {
    const store = useBoardStore.getState()

    // Bảng hiện đã có 2 cột: 'Cần làm' và 'Đang thực hiện'
    // Thêm tiếp 'Đã xong'
    const result1 = await store.addList(TEST_BOARD_ID, 'Đã xong')
    expect(result1.success).toBe(true)
    expect(result1.list?.title).toBe('Đã xong')

    // Thêm tiếp 'Lưu trữ'
    const result2 = await store.addList(TEST_BOARD_ID, 'Lưu trữ')
    expect(result2.success).toBe(true)
    expect(result2.list?.title).toBe('Lưu trữ')

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists).toHaveLength(4)
    expect(updatedBoard?.lists[0].title).toBe('Cần làm')
    expect(updatedBoard?.lists[1].title).toBe('Đang thực hiện')
    expect(updatedBoard?.lists[2].title).toBe('Đã xong')
    expect(updatedBoard?.lists[3].title).toBe('Lưu trữ')
  })

  // Scenario 2
  it('Scenario: Đổi tên một List trực tiếp ngay lập tức', async () => {
    const store = useBoardStore.getState()

    // Đổi tên cột 'Cần làm' (list-1) thành 'Backlog'
    const result = await store.renameList(TEST_BOARD_ID, 'list-1', 'Backlog')
    expect(result.success).toBe(true)

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    const renamedList = updatedBoard?.lists.find((l) => l.id === 'list-1')
    expect(renamedList?.title).toBe('Backlog')
  })

  // Scenario 3
  it('Scenario: Xóa List đang chứa thẻ công việc và xóa toàn bộ thẻ bên trong', async () => {
    const store = useBoardStore.getState()

    // Cột 'Đang thực hiện' (list-2) đang chứa 2 thẻ
    const boardBefore = store.getBoardById(TEST_BOARD_ID)
    const listToDelete = boardBefore?.lists.find((l) => l.id === 'list-2')
    expect(listToDelete?.cards.length).toBeGreaterThan(0)

    // Thực hiện xóa
    const result = await store.deleteList(TEST_BOARD_ID, 'list-2')
    expect(result.success).toBe(true)

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists).toHaveLength(1)
    expect(updatedBoard?.lists.find((l) => l.id === 'list-2')).toBeUndefined()
  })

  it('Scenario: Xóa List rỗng (0 thẻ) thành công', async () => {
    const store = useBoardStore.getState()

    // Cột 'Cần làm' (list-1) không chứa thẻ nào
    const result = await store.deleteList(TEST_BOARD_ID, 'list-1')
    expect(result.success).toBe(true)

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists).toHaveLength(1)
    expect(updatedBoard?.lists[0].id).toBe('list-2')
  })

  // Edge Case 1
  it('Edge Case: Tạo List thất bại do trùng tên trong cùng Board', async () => {
    const store = useBoardStore.getState()

    // Đã có cột 'Cần làm', cố gắng tạo thêm cột 'Cần làm' (kể cả khác hoa/thường)
    const result = await store.addList(TEST_BOARD_ID, 'cần làm')

    expect(result.success).toBe(false)
    expect(result.error).toBe(LIST_ERROR_MESSAGES.DUPLICATE_NAME)
    expect(result.error).toBe('Tên danh sách đã tồn tại trong bảng này')

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists).toHaveLength(2)
  })

  // Edge Case 2
  it('Edge Case: Tạo List thất bại khi Board đã đạt giới hạn tối đa 50 cột', async () => {
    // Tạo 50 lists cho board
    const fullLists = Array.from({ length: MAX_LISTS_PER_BOARD }, (_, i) => ({
      id: `list-limit-${i + 1}`,
      title: `Cột ${i + 1}`,
      cards: [],
    }))

    useBoardStore.setState((state) => ({
      boards: state.boards.map((b) =>
        b.id === TEST_BOARD_ID ? { ...b, lists: fullLists } : b
      ),
    }))

    const store = useBoardStore.getState()
    const result = await store.addList(TEST_BOARD_ID, 'List thứ 51')

    expect(result.success).toBe(false)
    expect(result.error).toBe(LIST_ERROR_MESSAGES.MAX_REACHED)
    expect(result.error).toBe('Bảng đã đạt số lượng danh sách tối đa')

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists).toHaveLength(MAX_LISTS_PER_BOARD)
  })

  // Edge Case 3
  it('Edge Case: Tạo List thất bại khi tên chỉ chứa khoảng trắng', async () => {
    const store = useBoardStore.getState()

    const result = await store.addList(TEST_BOARD_ID, '     ')

    expect(result.success).toBe(false)
    expect(result.error).toBe(LIST_ERROR_MESSAGES.EMPTY_NAME)
    expect(result.error).toBe('Tên danh sách không được để trống hoặc chỉ chứa khoảng trắng')

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists).toHaveLength(2)
  })

  // Edge Case 4
  it('Edge Case: Đổi tên List thất bại khi tên mới chỉ chứa khoảng trắng và giữ nguyên tên cũ', async () => {
    const store = useBoardStore.getState()

    const result = await store.renameList(TEST_BOARD_ID, 'list-1', '    ')

    expect(result.success).toBe(false)
    expect(result.error).toBe(LIST_ERROR_MESSAGES.RENAME_EMPTY)
    expect(result.error).toBe('Tên cột không được để trống hoặc chỉ chứa khoảng trắng')

    // Tên cột cũ giữ nguyên
    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists.find((l) => l.id === 'list-1')?.title).toBe('Cần làm')
  })

  // Edge Case 5
  it('Edge Case: Tạo List thất bại khi tên quá dài (> 50 ký tự)', async () => {
    const store = useBoardStore.getState()
    const tooLongName = 'A'.repeat(LIST_NAME_MAX_LENGTH + 1)

    const result = await store.addList(TEST_BOARD_ID, tooLongName)

    expect(result.success).toBe(false)
    expect(result.error).toBe(LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH))
    expect(result.error).toBe('Tên danh sách quá dài, tối đa 50 ký tự')

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists).toHaveLength(2)
  })

  it('Edge Case: Đổi tên List thất bại khi tên mới quá dài (> 50 ký tự)', async () => {
    const store = useBoardStore.getState()
    const tooLongName = 'B'.repeat(LIST_NAME_MAX_LENGTH + 1)

    const result = await store.renameList(TEST_BOARD_ID, 'list-1', tooLongName)

    expect(result.success).toBe(false)
    expect(result.error).toBe(LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH))

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists.find((l) => l.id === 'list-1')?.title).toBe('Cần làm')
  })

  // Edge Case 6
  it('Edge Case: Xử lý lỗi hệ thống khi đổi tên List (500) - Tên cột vẫn giữ nguyên', async () => {
    // Bật mô phỏng lỗi hệ thống
    useBoardStore.setState({ simulateListError: true })

    const store = useBoardStore.getState()
    const result = await store.renameList(TEST_BOARD_ID, 'list-1', 'Backlog mới')

    expect(result.success).toBe(false)
    expect(result.error).toBe(LIST_ERROR_MESSAGES.RENAME_SYSTEM_ERROR)
    expect(result.error).toBe('Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.')

    // Tên cột vẫn giữ nguyên là 'Cần làm'
    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    expect(updatedBoard?.lists.find((l) => l.id === 'list-1')?.title).toBe('Cần làm')
  })
})
