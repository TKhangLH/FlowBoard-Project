import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as dataMode from '../../../dataMode'
import * as apiModule from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { createCardSchema } from '../schemas/cardSchema'
import {
  CARD_ERROR_MESSAGES,
  CARD_TITLE_MAX_LENGTH,
  MAX_CARDS_PER_LIST,
} from '../constants/board.constants'

describe('PBI-011: Quản lý Card (Thẻ công việc) - Unit tests theo đặc tả', () => {
  const TEST_WORKSPACE_ID = 'ws-test-1'
  const TEST_BOARD_ID = 'board-test-1'
  const OTHER_BOARD_ID = 'board-test-2'
  const BACKLOG_LIST_ID = 'list-backlog'
  const INBOX_EMPTY_LIST_ID = 'list-inbox'

  beforeEach(() => {
    useBoardStore.setState({
      boards: [
        {
          id: TEST_BOARD_ID,
          name: 'FlowBoard MVP',
          workspaceId: TEST_WORKSPACE_ID,
          role: 'Admin',
          lists: [
            {
              id: BACKLOG_LIST_ID,
              title: 'Backlog',
              cards: [
                { id: 'card-existing-1', title: 'Phân tích yêu cầu' },
                { id: 'card-existing-2', title: 'Thiết kế CSDL' },
              ],
            },
            {
              id: INBOX_EMPTY_LIST_ID,
              title: 'Inbox',
              cards: [],
            },
          ],
        },
        {
          id: OTHER_BOARD_ID,
          name: 'Bảng Khác',
          workspaceId: TEST_WORKSPACE_ID,
          role: 'Member',
          lists: [
            {
              id: 'list-other',
              title: 'Cột của bảng khác',
              cards: [{ id: 'card-other-1', title: 'Thẻ bảng khác' }],
            },
          ],
        },
      ],
      currentBoardId: TEST_BOARD_ID,
      isLoading: false,
      errorMessage: null,
      simulateSystemError: false,
      simulateListError: false,
      simulateCardError: false,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('Tạo nhanh thẻ mới vào cuối danh sách đã có thẻ và tự động trim tiêu đề', async () => {
    const store = useBoardStore.getState()

    const result = await store.addCard(
      TEST_BOARD_ID,
      BACKLOG_LIST_ID,
      '  Thiết kế giao diện Đăng nhập  '
    )

    expect(result.success).toBe(true)
    expect(result.card).toBeDefined()
    expect(result.card?.title).toBe('Thiết kế giao diện Đăng nhập')

    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    const backlogList = updatedBoard?.lists.find((l) => l.id === BACKLOG_LIST_ID)
    expect(backlogList?.cards).toHaveLength(3)
    expect(backlogList?.cards[2].title).toBe('Thiết kế giao diện Đăng nhập')
    expect(backlogList?.cards[2].id).toBe(result.card?.id)
  })

  it('Tạo thẻ mới vào một List rỗng (xuất hiện ở vị trí đầu tiên và cuối cùng)', async () => {
    const store = useBoardStore.getState()

    const result = await store.addCard(TEST_BOARD_ID, INBOX_EMPTY_LIST_ID, 'Thẻ đầu tiên')

    expect(result.success).toBe(true)
    const updatedBoard = useBoardStore.getState().getBoardById(TEST_BOARD_ID)
    const inboxList = updatedBoard?.lists.find((l) => l.id === INBOX_EMPTY_LIST_ID)
    expect(inboxList?.cards).toHaveLength(1)
    expect(inboxList?.cards[0].title).toBe('Thẻ đầu tiên')
  })

  it('Tạo thẻ thất bại do tiêu đề trống (Validate bằng Zod)', async () => {
    const store = useBoardStore.getState()

    const zodResult = createCardSchema.safeParse({
      boardId: TEST_BOARD_ID,
      listId: BACKLOG_LIST_ID,
      title: '',
    })
    expect(zodResult.success).toBe(false)
    if (!zodResult.success) {
      expect(zodResult.error.issues[0].message).toBe(CARD_ERROR_MESSAGES.EMPTY_TITLE)
      expect(zodResult.error.issues[0].message).toBe('Tiêu đề thẻ không được để trống')
    }

    const result = await store.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, '')
    expect(result.success).toBe(false)
    expect(result.error).toBe('Tiêu đề thẻ không được để trống')

    const backlogList = useBoardStore
      .getState()
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
    expect(backlogList?.cards).toHaveLength(2)
  })

  it('Tạo thẻ thất bại khi tiêu đề chỉ chứa khoảng trắng', async () => {
    const store = useBoardStore.getState()

    const zodResult = createCardSchema.safeParse({
      boardId: TEST_BOARD_ID,
      listId: BACKLOG_LIST_ID,
      title: '   ',
    })
    expect(zodResult.success).toBe(false)
    if (!zodResult.success) {
      expect(zodResult.error.issues[0].message).toBe(CARD_ERROR_MESSAGES.WHITESPACE_ONLY_TITLE)
      expect(zodResult.error.issues[0].message).toBe(
        'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng'
      )
    }

    const result = await store.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, '   ')
    expect(result.success).toBe(false)
    expect(result.error).toBe('Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng')

    const backlogList = useBoardStore
      .getState()
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
    expect(backlogList?.cards).toHaveLength(2)
  })

  it('Cho phép tiêu đề đúng 255 ký tự (sau khi trim) và từ chối khi vượt 255 ký tự', async () => {
    const store = useBoardStore.getState()
    const exactTitle = `  ${'A'.repeat(CARD_TITLE_MAX_LENGTH)}  `
    const okResult = await store.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, exactTitle)
    expect(okResult.success).toBe(true)
    expect(okResult.card?.title).toHaveLength(CARD_TITLE_MAX_LENGTH)

    const tooLongTitle = 'B'.repeat(CARD_TITLE_MAX_LENGTH + 1)
    const failResult = await store.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, tooLongTitle)
    expect(failResult.success).toBe(false)
    expect(failResult.error).toBe(CARD_ERROR_MESSAGES.TITLE_TOO_LONG(CARD_TITLE_MAX_LENGTH))
    expect(failResult.error).toBe(`Tiêu đề thẻ quá dài, tối đa ${CARD_TITLE_MAX_LENGTH} ký tự`)
  })

  it('Từ chối khi boardId/listId rỗng hoặc chỉ chứa khoảng trắng, hoặc không tồn tại', async () => {
    const store = useBoardStore.getState()

    const emptyBoardId = await store.addCard('   ', BACKLOG_LIST_ID, 'Thẻ hợp lệ')
    expect(emptyBoardId.success).toBe(false)

    const emptyListId = await store.addCard(TEST_BOARD_ID, '   ', 'Thẻ hợp lệ')
    expect(emptyListId.success).toBe(false)

    const missingBoard = await store.addCard('board-khong-ton-tai', BACKLOG_LIST_ID, 'Thẻ hợp lệ')
    expect(missingBoard.success).toBe(false)
    expect(missingBoard.error).toBe('Không tìm thấy bảng.')

    const missingList = await store.addCard(TEST_BOARD_ID, 'list-khong-ton-tai', 'Thẻ hợp lệ')
    expect(missingList.success).toBe(false)
    expect(missingList.error).toBe('Không tìm thấy danh sách.')
  })

  it('Tạo Card thất bại khi List đã đạt giới hạn 500 thẻ', async () => {
    const fullCards = Array.from({ length: MAX_CARDS_PER_LIST }, (_, idx) => ({
      id: `card-limit-${idx + 1}`,
      title: `Thẻ ${idx + 1}`,
    }))

    useBoardStore.setState((state) => ({
      boards: state.boards.map((b) =>
        b.id === TEST_BOARD_ID
          ? {
            ...b,
            lists: b.lists.map((l) =>
              l.id === BACKLOG_LIST_ID ? { ...l, cards: fullCards } : l
            ),
          }
          : b
      ),
    }))

    const store = useBoardStore.getState()
    const result = await store.addCard(
      TEST_BOARD_ID,
      BACKLOG_LIST_ID,
      `Thẻ thứ ${MAX_CARDS_PER_LIST + 1}`
    )

    expect(result.success).toBe(false)
    expect(result.error).toBe(CARD_ERROR_MESSAGES.MAX_REACHED)
    expect(result.error).toBe('Danh sách đã đạt số lượng thẻ tối đa')

    const backlogList = useBoardStore
      .getState()
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
    expect(backlogList?.cards).toHaveLength(MAX_CARDS_PER_LIST)
  })

  it('Xử lý lỗi hệ thống khi tạo thẻ công việc mới (simulateCardError)', async () => {
    const store = useBoardStore.getState()
    store.setSimulateCardError(true)

    const result = await store.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, 'Thẻ gặp lỗi')

    expect(result.success).toBe(false)
    expect(result.error).toBe(CARD_ERROR_MESSAGES.SYSTEM_ERROR)
    expect(result.error).toBe('Đã xảy ra lỗi trong quá trình tạo thẻ. Vui lòng thử lại sau.')

    const backlogList = useBoardStore
      .getState()
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
    expect(backlogList?.cards).toHaveLength(2)
  })

  it('Trong API mode: gọi API thành công và tạo Card từ phản hồi của máy chủ', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.spyOn(apiModule, 'apiRequest').mockResolvedValue({
      data: {
        id: 'card-api-1',
        listId: BACKLOG_LIST_ID,
        title: 'Thẻ API mode',
        position: 'a0',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    })

    const store = useBoardStore.getState()
    const result = await store.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, 'Thẻ API mode')

    expect(result.success).toBe(true)
    expect(result.card).toEqual({ id: 'card-api-1', title: 'Thẻ API mode', position: 'a0' })

    const backlogList = useBoardStore
      .getState()
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
    expect(backlogList?.cards).toHaveLength(3)
    expect(backlogList?.cards[2]).toEqual({ id: 'card-api-1', title: 'Thẻ API mode', position: 'a0' })
  })

  it('Trong API mode: khi API trả lỗi thì không tạo Card cục bộ', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.spyOn(apiModule, 'apiRequest').mockRejectedValue(new apiModule.ApiError('Lỗi máy chủ', 500))

    const store = useBoardStore.getState()
    const result = await store.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, 'Thẻ API mode lỗi')

    expect(result.success).toBe(false)
    expect(result.error).toBe('Lỗi máy chủ')

    const backlogList = useBoardStore
      .getState()
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
    expect(backlogList?.cards).toHaveLength(2)
  })

  it('Cập nhật bất biến: giữ nguyên tham chiếu các Board/List khác và sinh ID không trùng', async () => {
    const stateBefore = useBoardStore.getState()
    const otherBoardBefore = stateBefore.getBoardById(OTHER_BOARD_ID)
    const inboxListBefore = stateBefore
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === INBOX_EMPTY_LIST_ID)

    const first = await stateBefore.addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, 'Thẻ mới 1')
    const second = await useBoardStore.getState().addCard(TEST_BOARD_ID, BACKLOG_LIST_ID, 'Thẻ mới 2')

    expect(first.success).toBe(true)
    expect(second.success).toBe(true)
    expect(first.card?.id).not.toBe(second.card?.id)

    const stateAfter = useBoardStore.getState()
    const otherBoardAfter = stateAfter.getBoardById(OTHER_BOARD_ID)
    const inboxListAfter = stateAfter
      .getBoardById(TEST_BOARD_ID)
      ?.lists.find((l) => l.id === INBOX_EMPTY_LIST_ID)

    expect(otherBoardAfter).toBe(otherBoardBefore)
    expect(inboxListAfter).toBe(inboxListBefore)
  })

  describe('PBI-023: Đổi tiêu đề Card (renameCard)', () => {
    it('Trong API mode: gọi PATCH /api/cards/:id với body { title } và cập nhật store khi thành công', async () => {
      vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
      const apiSpy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValue({
        data: {
          id: 'card-existing-1',
          listId: BACKLOG_LIST_ID,
          title: 'Thiết kế UI đăng nhập',
          position: 'a0',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      })

      const result = await useBoardStore
        .getState()
        .renameCard(TEST_BOARD_ID, 'card-existing-1', '  Thiết kế UI đăng nhập  ')

      expect(result.success).toBe(true)
      expect(result.card).toEqual({ id: 'card-existing-1', title: 'Thiết kế UI đăng nhập' })
      expect(apiSpy).toHaveBeenCalledWith(
        '/api/cards/card-existing-1',
        expect.objectContaining({
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Thiết kế UI đăng nhập' }),
        }),
        expect.any(Object),
      )

      const updatedCard = useBoardStore
        .getState()
        .getBoardById(TEST_BOARD_ID)
        ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
        ?.cards.find((c) => c.id === 'card-existing-1')
      expect(updatedCard?.title).toBe('Thiết kế UI đăng nhập')
    })

    it('Từ chối đổi tên khi tiêu đề rỗng, chỉ khoảng trắng hoặc vượt 255 ký tự mà không gọi API', async () => {
      vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
      const apiSpy = vi.spyOn(apiModule, 'apiRequest')

      const emptyRes = await useBoardStore.getState().renameCard(TEST_BOARD_ID, 'card-existing-1', '')
      expect(emptyRes).toEqual({
        success: false,
        error: 'Tiêu đề thẻ không được để trống',
      })

      const wsRes = await useBoardStore.getState().renameCard(TEST_BOARD_ID, 'card-existing-1', '   ')
      expect(wsRes).toEqual({
        success: false,
        error: 'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng',
      })

      const longRes = await useBoardStore
        .getState()
        .renameCard(TEST_BOARD_ID, 'card-existing-1', 'a'.repeat(CARD_TITLE_MAX_LENGTH + 1))
      expect(longRes).toEqual({
        success: false,
        error: `Tiêu đề thẻ quá dài, tối đa ${CARD_TITLE_MAX_LENGTH} ký tự`,
      })

      expect(apiSpy).not.toHaveBeenCalled()
    })

    it('Kiểm tra quyền card:update: chặn Observer đổi tên thẻ', async () => {
      useBoardStore.setState((state) => ({
        boards: state.boards.map((b) => (b.id === TEST_BOARD_ID ? { ...b, role: 'Observer' } : b)),
      }))

      const res = await useBoardStore.getState().renameCard(TEST_BOARD_ID, 'card-existing-1', 'Tên mới')
      expect(res.success).toBe(false)
      expect(res.error).toBe('Bạn không có quyền thực hiện thao tác này.')
    })

    it('Khi API trả lỗi: giữ nguyên tiêu đề cũ trong store và trả thông báo lỗi', async () => {
      vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
      vi.spyOn(apiModule, 'apiRequest').mockRejectedValue(
        new apiModule.ApiError('Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.', 500),
      )

      const res = await useBoardStore.getState().renameCard(TEST_BOARD_ID, 'card-existing-1', 'Tên lỗi')
      expect(res.success).toBe(false)
      expect(res.error).toBe('Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.')

      const card = useBoardStore
        .getState()
        .getBoardById(TEST_BOARD_ID)
        ?.lists.find((l) => l.id === BACKLOG_LIST_ID)
        ?.cards.find((c) => c.id === 'card-existing-1')
      expect(card?.title).toBe('Phân tích yêu cầu')
    })
  })

  describe('Lưu mô tả Markdown của Card', () => {
    it('gọi PATCH /api/cards/:id và cập nhật mô tả trong store khi API thành công', async () => {
        vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
        const description = '# Kế hoạch\n\n- [x] Hoàn tất'
        const apiSpy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValue({
          data: {
            id: 'card-existing-1',
            listId: BACKLOG_LIST_ID,
            title: 'Phân tích yêu cầu',
            description,
          },
        })

        const result = await useBoardStore.getState()
          .updateCardDescription(TEST_BOARD_ID, 'card-existing-1', description)

        expect(result.success).toBe(true)
        expect(apiSpy).toHaveBeenCalledWith(
          '/api/cards/card-existing-1',
          expect.objectContaining({
            method: 'PATCH',
            body: JSON.stringify({ description }),
          }),
          expect.any(Object),
        )
        expect(useBoardStore.getState().getBoardById(TEST_BOARD_ID)?.lists[0].cards[0].description).toBe(description)
    })

    it('khối mô tả vượt giới hạn và lỗi API không làm thay đổi store', async () => {
        vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
        const apiSpy = vi.spyOn(apiModule, 'apiRequest').mockRejectedValue(new apiModule.ApiError('Không lưu được mô tả.', 500))

        const invalid = await useBoardStore.getState()
          .updateCardDescription(TEST_BOARD_ID, 'card-existing-1', 'a'.repeat(10_001))
        expect(invalid.success).toBe(false)
        expect(apiSpy).not.toHaveBeenCalled()

        const failed = await useBoardStore.getState()
          .updateCardDescription(TEST_BOARD_ID, 'card-existing-1', 'Mô tả mới')
        expect(failed).toEqual({ success: false, error: 'Không lưu được mô tả.' })
        expect(useBoardStore.getState().getBoardById(TEST_BOARD_ID)?.lists[0].cards[0].description).toBeUndefined()
    })
  })
})
