// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import * as api from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { KanbanBoard } from '../components/KanbanBoard'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import { formatCommentTime, formatRelativeCommentTime, type CardCommentDto } from './comment'

const CARD_ID = '11111111-1111-4111-8111-111111111111'
const CARD_2_ID = '22222222-2222-4222-8222-222222222222'
const USER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const USER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const COMMENT_1_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const COMMENT_2_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const USER_A = {
  id: USER_A_ID,
  name: 'Nguyễn Văn A',
  email: 'nguyenvana@flowboard.local',
}

const makeBoard = (role: Board['role'] = 'Member'): Board => ({
  id: 'board-1',
  name: 'Dự án FlowBoard',
  workspaceId: 'ws-1',
  role,
  lists: [
    {
      id: 'list-1',
      title: 'Cần làm',
      cards: [
        { id: CARD_ID, title: 'Thiết kế giao diện Đăng nhập' },
        { id: CARD_2_ID, title: 'Xây dựng API xác thực' },
      ],
    },
  ],
})

const makeComment = (overrides: Partial<CardCommentDto> = {}): CardCommentDto => ({
  id: COMMENT_1_ID,
  cardId: CARD_ID,
  content: 'Mình đã bắt đầu thiết kế phần header.',
  isEdited: false,
  createdAt: '2026-01-01T03:00:00.000Z',
  updatedAt: '2026-01-01T03:00:00.000Z',
  author: {
    id: USER_A_ID,
    fullName: 'Nguyễn Văn A',
    email: 'nguyenvana@flowboard.local',
    avatarUrl: null,
    initials: 'NA',
  },
  ...overrides,
})

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function LiveBoard() {
  const current = useBoardStore(state => state.boards[0])
  return <KanbanBoard board={current} onBack={() => {}} />
}

let requestSpy: MockInstance<typeof api.apiRequest>
let commentQueue: Array<() => Promise<unknown>> = []

const queueComment = (factory: () => Promise<unknown>) => {
  commentQueue.push(factory)
}

const queueCommentValue = (value: unknown) => {
  commentQueue.push(() => Promise.resolve(value))
}

const queueCommentError = (error: unknown) => {
  commentQueue.push(() => Promise.reject(error))
}

const getCommentCalls = () =>
  requestSpy.mock.calls.filter(([path]) => path.includes('/comments'))

beforeEach(() => {
  commentQueue = []
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = true
    },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = false
    },
  })
  useAuthStore.setState({
    user: USER_A,
    token: 'synthetic-jwt-token',
    isAuthenticated: true,
  })
  useBoardStore.setState({ boards: [makeBoard('Member')] })

  requestSpy = vi.spyOn(api, 'apiRequest').mockImplementation((path: string) => {
    if (path.endsWith('/checklists')) {
      return Promise.resolve({
        data: {
          cardId: CARD_ID,
          summary: {
            totalChecklists: 0,
            totalItems: 0,
            completedItems: 0,
            progressPercentage: 0,
          },
          checklists: [],
        },
      })
    }
    if (!path.includes('/comments')) return Promise.resolve({ data: [] })
    const next = commentQueue.shift()
    if (!next) {
      return Promise.resolve({ data: [] })
    }
    return next()
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('PBI-018 BDD Scenarios — Quản lý Bình luận (Comments) trong thẻ', () => {
  it('Scenario 1: Gửi bình luận mới vào thẻ, hiển thị nội dung kèm Avatar, Tên và thời gian gửi', async () => {
    const createdComment = makeComment({
      id: COMMENT_1_ID,
      content: 'Mình đã bắt đầu thiết kế phần header.',
      createdAt: '2026-01-01T03:00:00.000Z',
      updatedAt: '2026-01-01T03:00:00.000Z',
    })

    queueCommentValue({ data: [] })
    queueCommentValue({ data: createdComment })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Chưa có bình luận.')

    const input = within(dialog).getByLabelText('Viết bình luận') as HTMLTextAreaElement
    fireEvent.change(input, {
      target: { value: '  Mình đã bắt đầu thiết kế phần header.  ' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }))

    await within(dialog).findByText('Mình đã bắt đầu thiết kế phần header.')
    expect(within(dialog).getByText('Nguyễn Văn A')).toBeTruthy()
    const commentRow = within(dialog).getByText(createdComment.content).closest('li')
    expect(commentRow && within(commentRow).getByLabelText('Avatar Nguyễn Văn A').textContent).toBe('NA')
    const time = within(dialog).getByText(formatRelativeCommentTime(createdComment.createdAt))
    expect(time.closest('time')?.title).toBe(formatCommentTime(createdComment.createdAt))
    expect(input.value).toBe('')

    const calls = getCommentCalls()
    expect(calls).toHaveLength(2)
    expect(calls[0][0]).toBe(`/api/cards/${CARD_ID}/comments`)
    expect(calls[0][1]?.method).toBe('GET')
    expect(calls[0][2]?.accessToken).toBe('synthetic-jwt-token')
    expect(calls[1][0]).toBe(`/api/cards/${CARD_ID}/comments`)
    expect(calls[1][1]?.method).toBe('POST')
    expect(JSON.parse(calls[1][1]?.body as string)).toEqual({
      content: 'Mình đã bắt đầu thiết kế phần header.',
      mentions: [],
    })
  })

  it('Scenario 2: Hiển thị bình luận mới nhất trước', async () => {
    const firstComment = makeComment({
      id: COMMENT_1_ID,
      content: 'Đã xong phần header.',
      createdAt: '2026-01-01T03:00:00.000Z',
      updatedAt: '2026-01-01T03:00:00.000Z',
      author: {
        id: USER_A_ID,
        fullName: 'Nguyễn Văn A',
        email: 'nguyenvana@flowboard.local',
        avatarUrl: null,
        initials: 'NA',
      },
    })
    const secondComment = makeComment({
      id: COMMENT_2_ID,
      content: 'Cần review phần footer.',
      createdAt: '2026-01-01T03:05:00.000Z',
      updatedAt: '2026-01-01T03:05:00.000Z',
      author: {
        id: USER_B_ID,
        fullName: 'Trần Thị B',
        email: 'tranthib@flowboard.local',
        avatarUrl: null,
        initials: 'TB',
      },
    })

    queueCommentValue({ data: [firstComment, secondComment] })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    const list = await within(dialog).findByRole('list', { name: 'Danh sách bình luận' })
    const items = within(list).getAllByRole('listitem')

    expect(items).toHaveLength(2)
    expect(items[0].getAttribute('data-comment-id')).toBe(COMMENT_2_ID)
    expect(items[0].textContent).toContain('Trần Thị B')
    expect(items[0].textContent).toContain('Cần review phần footer.')

    expect(items[1].getAttribute('data-comment-id')).toBe(COMMENT_1_ID)
    expect(items[1].textContent).toContain('Nguyễn Văn A')
    expect(items[1].textContent).toContain('Đã xong phần header.')
  })

  it.each(['Member', 'Admin'] as const)('Scenario 3 (%s): Chỉnh sửa bình luận của chính mình và cập nhật nội dung khi nhấn Lưu', async role => {
    useBoardStore.setState({ boards: [makeBoard(role)] })
    const initialComment = makeComment({
      id: COMMENT_1_ID,
      content: 'Mình đã bắt đầu thiết kế phần header.',
    })
    const updatedComment = makeComment({
      id: COMMENT_1_ID,
      content: 'Mình đã hoàn thành thiết kế phần header.',
      isEdited: true,
      updatedAt: '2026-01-01T03:10:00.000Z',
    })

    queueCommentValue({ data: [initialComment] })
    queueCommentValue({ data: updatedComment })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Mình đã bắt đầu thiết kế phần header.')

    // Bấm Chỉnh sửa rồi Hủy không gọi API
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chỉnh sửa' }))
    const editInput = within(dialog).getByLabelText(
      'Nội dung chỉnh sửa bình luận',
    ) as HTMLTextAreaElement
    expect(editInput.value).toBe('Mình đã bắt đầu thiết kế phần header.')
    fireEvent.change(editInput, { target: { value: 'Bản nháp hủy' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }))
    expect(within(dialog).getByText('Mình đã bắt đầu thiết kế phần header.')).toBeTruthy()
    expect(getCommentCalls()).toHaveLength(1)

    // Bấm Chỉnh sửa và Lưu nội dung mới
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chỉnh sửa' }))
    const activeEditInput = within(dialog).getByLabelText(
      'Nội dung chỉnh sửa bình luận',
    ) as HTMLTextAreaElement
    fireEvent.change(activeEditInput, {
      target: { value: '  Mình đã hoàn thành thiết kế phần header.  ' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }))

    await within(dialog).findByText('Mình đã hoàn thành thiết kế phần header.')
    expect(within(dialog).queryByLabelText('Nội dung chỉnh sửa bình luận')).toBeNull()
    expect(within(dialog).queryByText(/đã chỉnh sửa/i)).toBeNull()

    const calls = getCommentCalls()
    expect(calls).toHaveLength(2)
    expect(calls[1][0]).toBe(`/api/comments/${COMMENT_1_ID}`)
    expect(calls[1][1]?.method).toBe('PATCH')
    expect(JSON.parse(calls[1][1]?.body as string)).toEqual({
      content: 'Mình đã hoàn thành thiết kế phần header.',
      mentions: [],
    })
  })

  it.each(['Member', 'Admin'] as const)('Scenario 4 (%s): Xóa bình luận của chính mình qua xác nhận inline Xác nhận xóa / Hủy', async role => {
    useBoardStore.setState({ boards: [makeBoard(role)] })
    const ownComment = makeComment({
      id: COMMENT_1_ID,
      content: 'Mình đã hoàn thành thiết kế phần header.',
    })

    queueCommentValue({ data: [ownComment] })
    queueCommentValue({ data: { success: true }, message: 'Đã xóa bình luận thành công.' })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Mình đã hoàn thành thiết kế phần header.')

    // Chọn Xóa rồi nhấn Hủy giữ nguyên bình luận
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa' }))
    expect(within(dialog).getByRole('button', { name: 'Xác nhận xóa' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }))
    expect(within(dialog).queryByRole('button', { name: 'Xác nhận xóa' })).toBeNull()
    expect(within(dialog).getByText('Mình đã hoàn thành thiết kế phần header.')).toBeTruthy()
    expect(getCommentCalls()).toHaveLength(1)

    // Chọn Xóa và nhấn Xác nhận xóa
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận xóa' }))

    await within(dialog).findByText('Chưa có bình luận.')
    expect(within(dialog).queryByText('Mình đã hoàn thành thiết kế phần header.')).toBeNull()

    const calls = getCommentCalls()
    expect(calls).toHaveLength(2)
    expect(calls[1][0]).toBe(`/api/comments/${COMMENT_1_ID}`)
    expect(calls[1][1]?.method).toBe('DELETE')
  })

  it.each(['Member', 'Admin'] as const)('Scenario 5 (%s): Không hiển thị tùy chọn Chỉnh sửa hoặc Xóa đối với bình luận của người khác', async role => {
    useBoardStore.setState({ boards: [makeBoard(role)] })
    const otherUserComment = makeComment({
      id: COMMENT_2_ID,
      content: 'Cần review phần footer.',
      author: {
        id: USER_B_ID,
        fullName: 'Trần Thị B',
        email: 'tranthib@flowboard.local',
        avatarUrl: null,
        initials: 'TB',
      },
    })

    queueCommentValue({ data: [otherUserComment] })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Cần review phần footer.')

    const commentSection = within(dialog).getByLabelText('Bình luận của thẻ')
    expect(within(commentSection).queryByRole('button', { name: 'Chỉnh sửa' })).toBeNull()
    expect(within(commentSection).queryByRole('button', { name: 'Xóa' })).toBeNull()
    expect(getCommentCalls()).toHaveLength(1)
  })
})

describe('Phân quyền Observer, xử lý lỗi, giữ bản nháp và đổi thẻ', () => {
  it('Chỉ tải nhật ký khi bật chi tiết và lỗi nhật ký không làm mất bình luận', async () => {
    queueCommentValue({ data: [makeComment()] })
    requestSpy.mockImplementation((path: string) => {
      if (path.includes('/activities')) return Promise.reject(new api.ApiError('Lỗi nhật ký', 500, 'INTERNAL_ERROR'))
      if (path.endsWith('/checklists')) return Promise.resolve({ data: { cardId: CARD_ID, summary: {}, checklists: [] } })
      const next = commentQueue.shift()
      return next ? next() : Promise.resolve({ data: [] })
    })
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    const section = screen.getByLabelText('Hoạt động')
    expect(requestSpy.mock.calls.some(([path]) => path.includes('/activities'))).toBe(false)
    await within(section).findByText('Mình đã bắt đầu thiết kế phần header.')

    fireEvent.click(within(section).getByRole('button', { name: 'Hiện chi tiết' }))

    expect(await within(section).findByText(/Không tải được hoạt động/)).toBeTruthy()
    expect(within(section).getByText('Mình đã bắt đầu thiết kế phần header.')).toBeTruthy()
    expect(within(section).getByRole('button', { name: 'Thử lại' })).toBeTruthy()
  })

  it('Không gửi request bình luận khi chưa xác định người dùng đăng nhập', () => {
    useAuthStore.setState({ user: null, token: null, isAuthenticated: false })
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    expect(screen.queryByLabelText('Bình luận của thẻ')).toBeNull()
    expect(getCommentCalls()).toHaveLength(0)
  })

  it('Khóa gửi khi GET đang tải để response tải không ghi đè bình luận vừa tạo', async () => {
    const load = deferred<{ data: CardCommentDto[] }>()
    queueComment(() => load.promise)
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    const section = screen.getByLabelText('Bình luận của thẻ')
    const input = within(section).getByLabelText('Viết bình luận') as HTMLTextAreaElement
    expect(input.disabled).toBe(true)
    expect(within(section).queryByRole('button', { name: 'Lưu' })).toBeNull()
    fireEvent.click(input)
    expect(getCommentCalls()).toHaveLength(1)
    await act(async () => load.resolve({ data: [] }))
    expect(input.disabled).toBe(false)
  })

  it('Hiển thị theo thời gian tạo dù API trả mảng đảo thứ tự', async () => {
    queueCommentValue({ data: [
      makeComment({ id: COMMENT_2_ID, content: 'Mới hơn', createdAt: '2026-01-01T04:00:00.000Z' }),
      makeComment({ content: 'Cũ hơn' }),
    ] })
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    const list = await screen.findByRole('list', { name: 'Danh sách bình luận' })
    expect(within(list).getAllByRole('listitem').map(item => item.getAttribute('data-comment-id')))
      .toEqual([COMMENT_2_ID, COMMENT_1_ID])
  })

  it('Giữ bình luận và xác nhận inline khi xóa lỗi, khóa gửi lặp và cho phép thử lại', async () => {
    const deletion = deferred<{ data: { success: boolean } }>()
    queueCommentValue({ data: [makeComment()] })
    queueComment(() => deletion.promise)
    queueCommentValue({ data: { success: true } })
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    const section = screen.getByLabelText('Bình luận của thẻ')
    await within(section).findByText('Mình đã bắt đầu thiết kế phần header.')
    fireEvent.click(within(section).getByRole('button', { name: 'Xóa' }))
    fireEvent.click(within(section).getByRole('button', { name: 'Xác nhận xóa' }))
    const deleting = within(section).getByRole('button', { name: 'Đang xóa...' }) as HTMLButtonElement
    expect(deleting.disabled).toBe(true)
    expect((within(section).getByRole('button', { name: 'Hủy' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(deleting)
    expect(getCommentCalls()).toHaveLength(2)
    await act(async () => deletion.reject(new api.ApiError('Lỗi xóa', 500, 'INTERNAL_ERROR')))
    expect(within(section).getByRole('alert')).toBeTruthy()
    expect(within(section).getByText('Mình đã bắt đầu thiết kế phần header.')).toBeTruthy()
    fireEvent.click(within(section).getByRole('button', { name: 'Xác nhận xóa' }))
    await within(section).findByText('Chưa có bình luận.')
    expect(getCommentCalls()).toHaveLength(3)
  })

  it.each([
    ['rỗng', '   '], ['vượt 2000 ký tự', 'x'.repeat(2001)],
  ])('Không gửi nội dung %s khi tạo hoặc sửa', async (_case, content) => {
    queueCommentValue({ data: [makeComment()] })
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    const section = screen.getByLabelText('Bình luận của thẻ')
    await within(section).findByText('Mình đã bắt đầu thiết kế phần header.')
    fireEvent.change(within(section).getByLabelText('Viết bình luận'), { target: { value: content } })
    const createButton = within(section).getAllByRole('button', { name: 'Lưu' })[0] as HTMLButtonElement
    fireEvent.click(createButton)
    if (!content.trim()) {
      expect(createButton.disabled).toBe(true)
      expect(within(section).queryByRole('alert')).toBeNull()
    } else {
      expect(within(section).getAllByRole('alert')).toHaveLength(1)
    }
    fireEvent.click(within(section).getByRole('button', { name: 'Chỉnh sửa' }))
    fireEvent.change(within(section).getByLabelText('Nội dung chỉnh sửa bình luận'), { target: { value: content } })
    const saveButtons = within(section).getAllByRole('button', { name: 'Lưu' })
    fireEvent.click(saveButtons[saveButtons.length - 1])
    expect(within(section).getAllByRole('alert')).toHaveLength(content.trim() ? 2 : 1)
    expect(getCommentCalls()).toHaveLength(1)
  })

  it('Ẩn cả xác nhận xóa đã mở khi quyền thay đổi thành Observer', async () => {
    queueCommentValue({ data: [makeComment()] })
    const board = makeBoard()
    const { rerender } = render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    const section = screen.getByLabelText('Bình luận của thẻ')
    await within(section).findByText('Mình đã bắt đầu thiết kế phần header.')
    fireEvent.click(within(section).getByRole('button', { name: 'Xóa' }))
    expect(within(section).getByRole('button', { name: 'Xác nhận xóa' })).toBeTruthy()
    rerender(<CardDetailsModal board={{ ...board, role: 'Observer' }} card={board.lists[0].cards[0]} onClose={() => {}} />)
    expect(within(section).queryByRole('button')).toBeNull()
    expect(within(section).getByText('Mình đã bắt đầu thiết kế phần header.')).toBeTruthy()
    expect(getCommentCalls()).toHaveLength(1)
  })

  it('Observer chỉ được xem bình luận, không thể gửi mới hoặc sửa/xóa kể cả bình luận mang ID của mình', async () => {
    useBoardStore.setState({ boards: [makeBoard('Observer')] })
    queueCommentValue({ data: [makeComment()] })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Mình đã bắt đầu thiết kế phần header.')

    const commentSection = within(dialog).getByLabelText('Bình luận của thẻ')
    expect(within(commentSection).queryByLabelText('Viết bình luận')).toBeNull()
    expect(within(commentSection).queryByRole('button', { name: 'Lưu' })).toBeNull()
    expect(within(commentSection).queryByRole('button', { name: 'Chỉnh sửa' })).toBeNull()
    expect(within(commentSection).queryByRole('button', { name: 'Xóa' })).toBeNull()
  })

  it('Xử lý lỗi khi tải danh sách bình luận và cho phép bấm Thử lại thành công', async () => {
    queueCommentError(new api.ApiError('Lỗi máy chủ', 500, 'INTERNAL_ERROR'))
    queueCommentValue({ data: [makeComment()] })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    const commentSection = within(dialog).getByLabelText('Bình luận của thẻ')
    const alert = await within(commentSection).findByRole('alert')
    expect(alert.textContent).toContain('Đã xảy ra lỗi trong quá trình xử lý bình luận')

    fireEvent.click(within(commentSection).getByRole('button', { name: 'Thử lại' }))
    await within(commentSection).findByText('Mình đã bắt đầu thiết kế phần header.')
    expect(getCommentCalls()).toHaveLength(2)
  })

  it('Kiểm tra rỗng bằng Zod, khóa nút khi đang gửi/sửa và giữ nguyên bản nháp khi API lỗi để thử lại', async () => {
    const createDeferred = deferred<{ data: CardCommentDto }>()
    const editDeferred = deferred<{ data: CardCommentDto }>()
    const created = makeComment({ id: COMMENT_1_ID, content: 'Bình luận nháp' })
    const edited = makeComment({ id: COMMENT_1_ID, content: 'Bình luận đã sửa', isEdited: true })

    queueCommentValue({ data: [] })
    queueComment(() => createDeferred.promise)
    queueCommentValue({ data: created })
    queueComment(() => editDeferred.promise)
    queueCommentValue({ data: edited })

    render(<LiveBoard />)
    fireEvent.click(screen.getByText('Thiết kế giao diện Đăng nhập'))

    const dialog = await screen.findByRole('dialog')
    const commentSection = within(dialog).getByLabelText('Bình luận của thẻ')
    await within(commentSection).findByText('Chưa có bình luận.')

    // 1. Validate rỗng khi gửi mới không gọi API
    const createInput = within(commentSection).getByLabelText('Viết bình luận') as HTMLTextAreaElement
    fireEvent.change(createInput, { target: { value: '   ' } })
    fireEvent.click(within(commentSection).getByRole('button', { name: 'Lưu' }))
    expect((within(commentSection).getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(commentSection).queryByRole('alert')).toBeNull()
    expect(getCommentCalls()).toHaveLength(1)

    // 2. Gửi request thật, kiểm tra khóa nút chống gửi đúp
    fireEvent.change(createInput, { target: { value: 'Bình luận nháp' } })
    fireEvent.click(within(commentSection).getByRole('button', { name: 'Lưu' }))

    const sendingBtn = within(commentSection).getByRole('button', {
      name: 'Đang lưu...',
    }) as HTMLButtonElement
    expect(sendingBtn.disabled).toBe(true)
    expect(createInput.disabled).toBe(true)
    fireEvent.click(sendingBtn)
    expect(getCommentCalls()).toHaveLength(2)

    // Khi API lỗi, giữ nguyên bản nháp để bấm Gửi lại
    await act(async () => {
      createDeferred.reject(new api.ApiError('Lỗi mạng', 500, 'INTERNAL_ERROR'))
    })

    expect(await within(commentSection).findByRole('alert')).toBeTruthy()
    expect(createInput.value).toBe('Bình luận nháp')

    fireEvent.click(within(commentSection).getByRole('button', { name: 'Lưu' }))
    await within(commentSection).findByText('Bình luận nháp')
    expect(getCommentCalls()).toHaveLength(3)

    // 3. Khi sửa bình luận gặp lỗi API, giữ nguyên bản nháp đang sửa để thử lại
    fireEvent.click(within(commentSection).getByRole('button', { name: 'Chỉnh sửa' }))
    const editInput = within(commentSection).getByLabelText(
      'Nội dung chỉnh sửa bình luận',
    ) as HTMLTextAreaElement
    fireEvent.change(editInput, { target: { value: 'Bình luận đã sửa' } })
    fireEvent.click(within(commentSection).getByRole('button', { name: 'Lưu' }))

    const savingBtn = within(commentSection).getByRole('button', {
      name: 'Đang lưu...',
    }) as HTMLButtonElement
    expect(savingBtn.disabled).toBe(true)

    await act(async () => {
      editDeferred.reject(new api.ApiError('Lỗi cập nhật', 500, 'INTERNAL_ERROR'))
    })

    expect(await within(commentSection).findByRole('alert')).toBeTruthy()
    expect(
      (within(commentSection).getByLabelText('Nội dung chỉnh sửa bình luận') as HTMLTextAreaElement)
        .value,
    ).toBe('Bình luận đã sửa')

    fireEvent.click(within(commentSection).getByRole('button', { name: 'Lưu' }))
    await within(commentSection).findByText('Bình luận đã sửa')
    expect(getCommentCalls()).toHaveLength(5)
  })

  it('Bỏ qua response cũ khi người dùng đổi sang thẻ khác trong lúc đang tải bình luận', async () => {
    const firstCardLoad = deferred<{ data: CardCommentDto[] }>()
    const secondCardLoad = deferred<{ data: CardCommentDto[] }>()

    queueComment(() => firstCardLoad.promise)
    queueComment(() => secondCardLoad.promise)

    const board = makeBoard('Member')
    const { rerender } = render(
      <CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />,
    )

    rerender(<CardDetailsModal board={board} card={board.lists[0].cards[1]} onClose={() => {}} />)

    await act(async () => {
      secondCardLoad.resolve({
        data: [
          makeComment({
            id: COMMENT_2_ID,
            cardId: CARD_2_ID,
            content: 'Bình luận của Thẻ 2',
          }),
        ],
      })
    })

    const dialog = screen.getByRole('dialog')
    await within(dialog).findByText('Bình luận của Thẻ 2')

    await act(async () => {
      firstCardLoad.resolve({
        data: [
          makeComment({
            id: COMMENT_1_ID,
            cardId: CARD_ID,
            content: 'Bình luận cũ của Thẻ 1',
          }),
        ],
      })
    })

    expect(within(dialog).getByText('Bình luận của Thẻ 2')).toBeTruthy()
    expect(within(dialog).queryByText('Bình luận cũ của Thẻ 1')).toBeNull()
  })

  it('Không hiển thị response hoặc bản nháp của phiên người dùng trước sau khi đổi tài khoản', async () => {
    const oldLoad = deferred<{ data: CardCommentDto[] }>()
    queueComment(() => oldLoad.promise)
    queueCommentValue({ data: [makeComment({ content: 'Bình luận cho phiên mới' })] })
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    await act(async () => {
      useAuthStore.setState({ user: { id: USER_B_ID, name: 'Trần Thị B', email: 'other@example.invalid' } })
    })
    await screen.findByText('Bình luận cho phiên mới')
    await act(async () => oldLoad.resolve({ data: [makeComment({ content: 'Response của phiên trước' })] }))
    const section = screen.getByLabelText('Bình luận của thẻ')
    expect(within(section).queryByText('Response của phiên trước')).toBeNull()
    expect(within(section).queryByRole('button', { name: 'Chỉnh sửa' })).toBeNull()
    expect(within(section).queryByRole('button', { name: 'Xóa' })).toBeNull()
  })
})
