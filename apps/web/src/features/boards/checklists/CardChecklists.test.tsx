// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import * as api from '../../../api'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { KanbanBoard } from '../components/KanbanBoard'
import { openCardFromTitle } from '../test-utils/openCardFromTitle'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board } from '../types/board.types'
import type {
  CardChecklistsResponseDto,
  ChecklistDto,
  ChecklistItemDto,
  ChecklistItemUpdateResponseDto,
} from './checklist'

const CARD_ID = '11111111-1111-4111-8111-111111111111'
const CARD_2_ID = '22222222-2222-4222-8222-222222222222'
const CHECKLIST_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CHECKLIST_2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ITEM_1_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const ITEM_2_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const NOW_ISO = '2026-11-04T15:00:00.000Z'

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

const makeItem = (overrides: Partial<ChecklistItemDto> = {}): ChecklistItemDto => ({
  id: ITEM_1_ID,
  checklistId: CHECKLIST_1_ID,
  content: 'Vẽ wireframe',
  isCompleted: false,
  position: 0,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
  ...overrides,
})

const makeChecklist = (overrides: Partial<ChecklistDto> = {}): ChecklistDto => ({
  id: CHECKLIST_1_ID,
  cardId: CARD_ID,
  title: 'Thiết kế UI',
  position: 0,
  totalItems: 0,
  completedItems: 0,
  progressPercentage: 0,
  items: [],
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
  ...overrides,
})

const makeCardChecklistsDto = (
  checklists: ChecklistDto[] = [],
  cardId = CARD_ID,
): { data: CardChecklistsResponseDto } => {
  const totalItems = checklists.reduce((sum, ck) => sum + ck.totalItems, 0)
  const completedItems = checklists.reduce((sum, ck) => sum + ck.completedItems, 0)
  const progressPercentage = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0
  return {
    data: {
      cardId,
      summary: {
        totalChecklists: checklists.length,
        totalItems,
        completedItems,
        progressPercentage,
      },
      checklists,
    },
  }
}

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
  return <KanbanBoard board={current} onBack={() => { }} />
}

let requestSpy: MockInstance<typeof api.apiRequest>

beforeEach(() => {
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
  useAuthStore.setState({ token: 'synthetic-jwt-token', isAuthenticated: true })
  useBoardStore.setState({ boards: [makeBoard('Member')] })
  // Keep the checklist queue/call assertions scoped to checklist requests.
  // The modal also reads activities, which has an independent response.
  const checklistRequests = vi.fn<typeof api.apiRequest>()
  requestSpy = checklistRequests
  vi.spyOn(api, 'apiRequest').mockImplementation(<T,>(...args: Parameters<typeof api.apiRequest>): Promise<T> => {
    const [path, init] = args
    if (/^\/api\/cards\/[^/]+\/activities(?:\?|$)/.test(path) && (init?.method ?? 'GET') === 'GET') {
      return Promise.resolve({ data: [] } as T)
    }
    return checklistRequests(...args) as Promise<T>
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('PBI-015 BDD Scenarios — Quản lý Danh sách kiểm tra (Checklist) trong thẻ', () => {
  it('renames and removes a checklist and its items through the existing API', async () => {
    const item = makeItem({ isCompleted: true })
    const checklist = makeChecklist({ items: [item], totalItems: 1, completedItems: 1, progressPercentage: 100 })
    requestSpy
      .mockResolvedValueOnce(makeCardChecklistsDto([checklist]))
      .mockResolvedValueOnce({ data: { ...checklist, title: 'Tiêu đề mới' } })
      .mockResolvedValueOnce({ data: { item: { ...item, content: 'Mục mới' },
        checklistSummary: { totalItems: 1, completedItems: 1, progressPercentage: 100 } } })
      .mockResolvedValueOnce({ data: { totalItems: 0, completedItems: 0, progressPercentage: 0 } })
      .mockResolvedValueOnce({ data: { success: true } })
    const board = makeBoard()
    render(<CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa checklist Thiết kế UI' }))
    fireEvent.change(screen.getByLabelText('Tiêu đề Checklist'), { target: { value: 'Tiêu đề mới' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    await screen.findByRole('heading', { name: 'Tiêu đề mới' })

    fireEvent.click(screen.getByRole('button', { name: 'Sửa mục Vẽ wireframe' }))
    fireEvent.change(screen.getByLabelText('Nội dung mục'), { target: { value: 'Mục mới' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa mục Mục mới' }))
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa' }))
    await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0'))

    fireEvent.click(screen.getByRole('button', { name: 'Xóa checklist Tiêu đề mới' }))
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Tiêu đề mới' })).toBeNull())
    expect(requestSpy.mock.calls.map(([path, init]) => [init?.method, path])).toEqual([
      ['GET', `/api/cards/${CARD_ID}/checklists`],
      ['PATCH', `/api/checklists/${CHECKLIST_1_ID}`],
      ['PATCH', `/api/checklist-items/${ITEM_1_ID}`],
      ['DELETE', `/api/checklist-items/${ITEM_1_ID}`],
      ['DELETE', `/api/checklists/${CHECKLIST_1_ID}`],
    ])
  })

  it('Scenario 1: Tạo một Checklist mới trong thẻ', async () => {
    requestSpy
      .mockResolvedValueOnce(makeCardChecklistsDto([]))
      .mockResolvedValueOnce({ data: makeChecklist() })

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    await screen.findByRole('button', { name: 'Checklist' })
    expect(screen.queryByText('Thẻ chưa có danh sách kiểm tra.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }))
    const titleInput = screen.getByLabelText('Tiêu đề Checklist')
    fireEvent.change(titleInput, { target: { value: 'Thiết kế UI' } })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Thiết kế UI' })).toBeTruthy()
    })

    expect(requestSpy).toHaveBeenCalledTimes(2)
    expect(requestSpy.mock.calls[0][0]).toBe(`/api/cards/${CARD_ID}/checklists`)
    expect(requestSpy.mock.calls[0][2]).toMatchObject({ accessToken: 'synthetic-jwt-token' })
    expect(requestSpy.mock.calls[1][0]).toBe(`/api/cards/${CARD_ID}/checklists`)
    expect(requestSpy.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ title: 'Thiết kế UI' }),
    })
    expect(requestSpy.mock.calls[1][2]).toMatchObject({ accessToken: 'synthetic-jwt-token' })
  })

  it('Scenario 2: Thêm các mục vào Checklist bằng phím Enter', async () => {
    const item1 = makeItem({ id: ITEM_1_ID, content: 'Vẽ wireframe', position: 0 })
    const item2 = makeItem({ id: ITEM_2_ID, content: 'Tạo mockup', position: 1 })

    requestSpy
      .mockResolvedValueOnce(makeCardChecklistsDto([makeChecklist()]))
      .mockResolvedValueOnce({
        data: {
          item: item1,
          checklistSummary: { totalItems: 1, completedItems: 0, progressPercentage: 0 },
        } satisfies ChecklistItemUpdateResponseDto,
      })
      .mockResolvedValueOnce({
        data: {
          item: item2,
          checklistSummary: { totalItems: 2, completedItems: 0, progressPercentage: 0 },
        } satisfies ChecklistItemUpdateResponseDto,
      })

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    const addItemInput = (await screen.findByLabelText('Thêm mục vào Thiết kế UI')) as HTMLInputElement

    fireEvent.change(addItemInput, { target: { value: 'Vẽ wireframe' } })
    fireEvent.keyDown(addItemInput, { key: 'Enter', code: 'Enter' })

    await waitFor(() => {
      expect(screen.getByText('Vẽ wireframe')).toBeTruthy()
      expect(addItemInput.value).toBe('')
    })

    fireEvent.change(addItemInput, { target: { value: 'Tạo mockup' } })
    fireEvent.keyDown(addItemInput, { key: 'Enter', code: 'Enter' })

    await waitFor(() => {
      expect(screen.getByText('Tạo mockup')).toBeTruthy()
      expect(addItemInput.value).toBe('')
    })

    expect(requestSpy).toHaveBeenCalledTimes(3)
    expect(requestSpy.mock.calls[1][0]).toBe(`/api/checklists/${CHECKLIST_1_ID}/items`)
    expect(JSON.parse(requestSpy.mock.calls[1][1]?.body as string)).toEqual({
      content: 'Vẽ wireframe',
    })
    expect(requestSpy.mock.calls[2][0]).toBe(`/api/checklists/${CHECKLIST_1_ID}/items`)
    expect(JSON.parse(requestSpy.mock.calls[2][1]?.body as string)).toEqual({
      content: 'Tạo mockup',
    })
  })

  it('Scenario 3 & 4: Tích chọn hoàn thành và bỏ tích chọn một mục trong Checklist', async () => {
    const item1 = makeItem({ id: ITEM_1_ID, content: 'Vẽ wireframe', isCompleted: false, position: 0 })
    const item2 = makeItem({ id: ITEM_2_ID, content: 'Tạo mockup', isCompleted: false, position: 1 })

    requestSpy
      .mockResolvedValueOnce(
        makeCardChecklistsDto([
          makeChecklist({
            totalItems: 2,
            completedItems: 0,
            progressPercentage: 0,
            items: [item1, item2],
          }),
        ]),
      )
      .mockResolvedValueOnce({
        data: {
          item: { ...item1, isCompleted: true },
          checklistSummary: { totalItems: 2, completedItems: 1, progressPercentage: 50 },
        } satisfies ChecklistItemUpdateResponseDto,
      })
      .mockResolvedValueOnce({
        data: {
          item: { ...item1, isCompleted: false },
          checklistSummary: { totalItems: 2, completedItems: 0, progressPercentage: 0 },
        } satisfies ChecklistItemUpdateResponseDto,
      })

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    const checkbox = (await screen.findByRole('checkbox', { name: 'Vẽ wireframe' })) as HTMLInputElement
    expect(checkbox.checked).toBe(false)

    // Scenario 3: Tích chọn
    fireEvent.click(checkbox)
    await waitFor(() => {
      expect(checkbox.checked).toBe(true)
      expect(screen.getByText('50%')).toBeTruthy()
    })
    expect(requestSpy.mock.calls[1][0]).toBe(`/api/checklist-items/${ITEM_1_ID}`)
    expect(JSON.parse(requestSpy.mock.calls[1][1]?.body as string)).toEqual({
      isCompleted: true,
    })

    // Scenario 4: Bỏ tích chọn
    fireEvent.click(checkbox)
    await waitFor(() => {
      expect(checkbox.checked).toBe(false)
      expect(screen.getByText('0%')).toBeTruthy()
    })
    expect(requestSpy.mock.calls[2][0]).toBe(`/api/checklist-items/${ITEM_1_ID}`)
    expect(JSON.parse(requestSpy.mock.calls[2][1]?.body as string)).toEqual({
      isCompleted: false,
    })
  })

  it('Scenario 5: Thanh tiến độ hiển thị đúng phần trăm hoàn thành (2/4 mục = 50%)', async () => {
    const items = [
      makeItem({ id: 'i-1', content: 'Mục 1', isCompleted: true, position: 0 }),
      makeItem({ id: 'i-2', content: 'Mục 2', isCompleted: true, position: 1 }),
      makeItem({ id: 'i-3', content: 'Mục 3', isCompleted: false, position: 2 }),
      makeItem({ id: 'i-4', content: 'Mục 4', isCompleted: false, position: 3 }),
    ]

    requestSpy.mockResolvedValueOnce(
      makeCardChecklistsDto([
        makeChecklist({
          totalItems: 4,
          completedItems: 2,
          progressPercentage: 50,
          items,
        }),
      ]),
    )

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    await waitFor(() => {
      expect(screen.getByText('50%')).toBeTruthy()
    })

    const progressbar = screen.getByRole('progressbar', { name: 'Tiến độ Thiết kế UI' })
    expect(progressbar.getAttribute('aria-valuenow')).toBe('50')
  })

  it('Scenario 6: Tạo nhiều Checklist trong một thẻ', async () => {
    const ck1 = makeChecklist({ id: CHECKLIST_1_ID, title: 'Thiết kế UI', position: 0 })
    const ck2 = makeChecklist({ id: CHECKLIST_2_ID, title: 'Phát triển Backend', position: 1 })

    requestSpy
      .mockResolvedValueOnce(makeCardChecklistsDto([]))
      .mockResolvedValueOnce({ data: ck1 })
      .mockResolvedValueOnce({ data: ck2 })

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    await screen.findByRole('button', { name: 'Checklist' })
    expect(screen.queryByText('Thẻ chưa có danh sách kiểm tra.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }))
    fireEvent.change(screen.getByLabelText('Tiêu đề Checklist'), { target: { value: 'Thiết kế UI' } })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    await screen.findByRole('heading', { name: 'Thiết kế UI' })

    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }))
    fireEvent.change(screen.getByLabelText('Tiêu đề Checklist'), {
      target: { value: 'Phát triển Backend' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Thiết kế UI' })).toBeTruthy()
      expect(screen.getByRole('heading', { name: 'Phát triển Backend' })).toBeTruthy()
    })
  })
})

describe('Phân quyền, khóa thao tác đang gửi, xử lý lỗi và đổi thẻ', () => {
  it('Observer chỉ được xem Checklist và tiến độ, không có nút tạo hay tích chọn mục', async () => {
    useBoardStore.setState({ boards: [makeBoard('Observer')] })
    requestSpy.mockResolvedValueOnce(
      makeCardChecklistsDto([
        makeChecklist({
          totalItems: 1,
          completedItems: 0,
          progressPercentage: 0,
          items: [makeItem()],
        }),
      ]),
    )

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    await screen.findByRole('heading', { name: 'Thiết kế UI' })
    expect(screen.getByRole('button', { name: 'Checklist' })).toBeTruthy()
    expect(screen.queryByLabelText('Tiêu đề Checklist')).toBeNull()
    expect(screen.queryByLabelText('Thêm mục vào Thiết kế UI')).toBeNull()
    expect((screen.getByRole('button', { name: 'Xóa checklist Thiết kế UI' }) as HTMLButtonElement).disabled).toBe(true)

    const checkbox = screen.getByRole('checkbox', { name: 'Vẽ wireframe' }) as HTMLInputElement
    expect(checkbox.disabled).toBe(true)
    expect(requestSpy).toHaveBeenCalledTimes(1)
  })

  it('Xử lý lỗi tải danh sách và cho phép bấm Thử lại thành công', async () => {
    requestSpy
      .mockRejectedValueOnce(new api.ApiError('Lỗi máy chủ', 500, 'INTERNAL_ERROR'))
      .mockResolvedValueOnce(makeCardChecklistsDto([makeChecklist()]))

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Đã xảy ra lỗi trong quá trình xử lý danh sách kiểm tra')

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await screen.findByRole('heading', { name: 'Thiết kế UI' })
    expect(requestSpy).toHaveBeenCalledTimes(2)
  })

  it('Khóa nút khi đang gửi, giữ bản nháp khi API lỗi và gửi lại thành công', async () => {
    const createDeferred = deferred<{ data: ChecklistDto }>()
    requestSpy
      .mockResolvedValueOnce(makeCardChecklistsDto([]))
      .mockReturnValueOnce(createDeferred.promise)
      .mockResolvedValueOnce({ data: makeChecklist({ title: 'Checklist nháp' }) })

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')
    await screen.findByRole('button', { name: 'Checklist' })
    expect(screen.queryByText('Thẻ chưa có danh sách kiểm tra.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }))
    const input = screen.getByLabelText('Tiêu đề Checklist') as HTMLInputElement

    // Validate rỗng không gọi API
    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    expect(screen.getByRole('alert').textContent).toBe('Tiêu đề không được để trống.')
    expect(requestSpy).toHaveBeenCalledTimes(1)

    // Gửi request thật, kiểm tra khóa nút chống gửi đúp
    fireEvent.change(input, { target: { value: 'Checklist nháp' } })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))

    const pendingBtn = screen.getByRole('button', { name: 'Đang thêm...' }) as HTMLButtonElement
    expect(pendingBtn.disabled).toBe(true)
    fireEvent.click(pendingBtn)
    expect(requestSpy).toHaveBeenCalledTimes(2)

    // Khi API trả lỗi, giữ nguyên bản nháp để người dùng bấm Thêm thử lại
    await act(async () => {
      createDeferred.reject(new api.ApiError('Lỗi mạng', 500, 'INTERNAL_ERROR'))
    })

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect((screen.getByLabelText('Tiêu đề Checklist') as HTMLInputElement).value).toBe('Checklist nháp')

    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    await screen.findByRole('heading', { name: 'Checklist nháp' })
    expect(requestSpy).toHaveBeenCalledTimes(3)
  })

  it('Bỏ qua response cũ khi người dùng đổi sang thẻ khác trong lúc đang tải', async () => {
    const firstCardLoad = deferred<{ data: CardChecklistsResponseDto }>()
    const secondCardLoad = deferred<{ data: CardChecklistsResponseDto }>()

    requestSpy
      .mockReturnValueOnce(firstCardLoad.promise)
      .mockReturnValueOnce(secondCardLoad.promise)

    const board = makeBoard('Member')
    const { rerender } = render(
      <CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={() => { }} />,
    )

    // Đổi sang thẻ thứ 2 trước khi request của thẻ thứ 1 trả về
    rerender(<CardDetailsModal board={board} card={board.lists[0].cards[1]} onClose={() => { }} />)

    await act(async () => {
      secondCardLoad.resolve(
        makeCardChecklistsDto(
          [makeChecklist({ id: CHECKLIST_2_ID, cardId: CARD_2_ID, title: 'Checklist Thẻ 2' })],
          CARD_2_ID,
        ),
      )
    })

    await screen.findByRole('heading', { name: 'Checklist Thẻ 2' })

    // Response muộn của thẻ 1 trả về sau đó không được ghi đè UI của thẻ 2
    await act(async () => {
      firstCardLoad.resolve(
        makeCardChecklistsDto([makeChecklist({ title: 'Checklist Thẻ 1 Cũ' })], CARD_ID),
      )
    })

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Checklist Thẻ 2' })).toBeTruthy()
    expect(within(dialog).queryByRole('heading', { name: 'Checklist Thẻ 1 Cũ' })).toBeNull()
  })

  it('Khóa các thao tác ghi trong cùng checklist khi đang thêm mục hoặc tick mục nhưng checklist khác vẫn thao tác được', async () => {
    const OTHER_CHECKLIST_ITEM_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    const item1 = makeItem({ id: ITEM_1_ID, checklistId: CHECKLIST_1_ID, content: 'Vẽ wireframe' })
    const item2 = makeItem({
      id: ITEM_2_ID,
      checklistId: CHECKLIST_1_ID,
      content: 'Phối màu',
      position: 1,
    })
    const otherItem = makeItem({
      id: OTHER_CHECKLIST_ITEM_ID,
      checklistId: CHECKLIST_2_ID,
      content: 'Chạy unit test',
    })

    const addItemDeferred = deferred<{ data: ChecklistItemUpdateResponseDto }>()
    const toggleItemDeferred = deferred<{ data: ChecklistItemUpdateResponseDto }>()

    requestSpy
      .mockResolvedValueOnce(
        makeCardChecklistsDto([
          makeChecklist({
            id: CHECKLIST_1_ID,
            title: 'Thiết kế UI',
            items: [item1],
            totalItems: 1,
            completedItems: 0,
            progressPercentage: 0,
          }),
          makeChecklist({
            id: CHECKLIST_2_ID,
            title: 'Kiểm thử',
            position: 1,
            items: [otherItem],
            totalItems: 1,
            completedItems: 0,
            progressPercentage: 0,
          }),
        ]),
      )
      .mockReturnValueOnce(addItemDeferred.promise)
      .mockResolvedValueOnce({
        data: {
          item: { ...otherItem, isCompleted: true },
          checklistSummary: { totalItems: 1, completedItems: 1, progressPercentage: 100 },
        },
      })
      .mockReturnValueOnce(toggleItemDeferred.promise)

    render(<LiveBoard />)
    await openCardFromTitle('Thiết kế giao diện Đăng nhập')

    const dialog = await screen.findByRole('dialog')
    const ck1Box = await within(dialog).findByLabelText('Checklist Thiết kế UI')
    const ck2Box = await within(dialog).findByLabelText('Checklist Kiểm thử')

    // 1. Bắt đầu thêm mục ở Checklist 1 (request đang chạy)
    const ck1Input = within(ck1Box).getByLabelText('Thêm mục vào Thiết kế UI') as HTMLInputElement
    fireEvent.change(ck1Input, { target: { value: 'Phối màu' } })
    fireEvent.keyDown(ck1Input, { key: 'Enter', code: 'Enter' })

    expect(requestSpy).toHaveBeenCalledTimes(2)
    expect(ck1Input.disabled).toBe(true)
    expect((within(ck1Box).getByRole('button', { name: 'Đang thêm...' }) as HTMLButtonElement).disabled).toBe(
      true,
    )

    // Checkbox trong cùng Checklist 1 phải bị khóa và không thể gửi PATCH song song
    const ck1Checkbox = within(ck1Box).getByRole('checkbox', { name: 'Vẽ wireframe' }) as HTMLInputElement
    expect(ck1Checkbox.disabled).toBe(true)
    fireEvent.click(ck1Checkbox)
    expect(requestSpy).toHaveBeenCalledTimes(2)

    // Trong khi đó Checklist 2 vẫn hoàn toàn thao tác được
    const ck2Checkbox = within(ck2Box).getByRole('checkbox', { name: 'Chạy unit test' }) as HTMLInputElement
    const ck2Input = within(ck2Box).getByLabelText('Thêm mục vào Kiểm thử') as HTMLInputElement
    expect(ck2Checkbox.disabled).toBe(false)
    expect(ck2Input.disabled).toBe(false)

    fireEvent.click(ck2Checkbox)
    await waitFor(() => {
      expect(within(ck2Box).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
    })
    expect(requestSpy).toHaveBeenCalledTimes(3)

    // Hoàn tất thêm mục ở Checklist 1 -> mở khóa lại Checklist 1
    await act(async () => {
      addItemDeferred.resolve({
        data: {
          item: item2,
          checklistSummary: { totalItems: 2, completedItems: 0, progressPercentage: 0 },
        },
      })
    })

    await within(ck1Box).findByText('Phối màu')
    expect(ck1Checkbox.disabled).toBe(false)
    expect(ck1Input.disabled).toBe(false)

    // 2. Bắt đầu tick mục ở Checklist 1 (request đang chạy) -> khóa thêm mục và các checkbox khác trong Checklist 1
    fireEvent.change(ck1Input, { target: { value: 'Mục thứ 3' } })
    fireEvent.click(ck1Checkbox)
    expect(requestSpy).toHaveBeenCalledTimes(4)

    const ck1SecondCheckbox = within(ck1Box).getByRole('checkbox', { name: 'Phối màu' }) as HTMLInputElement
    const ck1SubmitBtn = within(ck1Box).getByRole('button', { name: 'Thêm mục' }) as HTMLButtonElement
    expect(ck1Checkbox.disabled).toBe(true)
    expect(ck1SecondCheckbox.disabled).toBe(true)
    expect(ck1Input.disabled).toBe(true)
    expect(ck1SubmitBtn.disabled).toBe(true)

    // Cố nhấn Enter hoặc submit form thêm mục trên Checklist 1 khi đang tick đều bị chặn
    fireEvent.keyDown(ck1Input, { key: 'Enter', code: 'Enter' })
    fireEvent.click(ck1SubmitBtn)
    expect(requestSpy).toHaveBeenCalledTimes(4)

    // Hoàn tất tick mục ở Checklist 1 -> cập nhật tiến độ 50% và mở khóa
    await act(async () => {
      toggleItemDeferred.resolve({
        data: {
          item: { ...item1, isCompleted: true },
          checklistSummary: { totalItems: 2, completedItems: 1, progressPercentage: 50 },
        },
      })
    })

    await waitFor(() => {
      expect(within(ck1Box).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50')
    })
    expect(ck1Checkbox.disabled).toBe(false)
    expect(ck1SecondCheckbox.disabled).toBe(false)
    expect(ck1Input.disabled).toBe(false)
    expect(ck1SubmitBtn.disabled).toBe(false)
  })

  it('Lưu bền vững qua API: tạo 2 checklist, thêm 2 mục bằng Enter, tick 1 mục đạt 50%, đóng/mở lại modal, bỏ tick về 0% và kiểm tra Observer chỉ xem', async () => {
    vi.mocked(api.apiRequest).mockRestore()
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const serverCardId = '99999999-9999-4999-8999-999999999999'
    const serverChecklists: ChecklistDto[] = []

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const url = new URL(rawUrl, 'http://localhost')
      const method = (init?.method ?? 'GET').toUpperCase()
      const body = init?.body ? JSON.parse(String(init.body)) : undefined

      if (url.pathname === `/api/cards/${serverCardId}/checklists` && method === 'GET') {
        return new Response(
          JSON.stringify(makeCardChecklistsDto(structuredClone(serverChecklists), serverCardId)),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.pathname === `/api/cards/${serverCardId}/checklists` && method === 'POST') {
        const created = makeChecklist({
          id: serverChecklists.length === 0 ? CHECKLIST_1_ID : CHECKLIST_2_ID,
          cardId: serverCardId,
          title: body.title,
          position: serverChecklists.length,
          items: [],
          totalItems: 0,
          completedItems: 0,
          progressPercentage: 0,
        })
        serverChecklists.push(created)
        return new Response(JSON.stringify({ data: structuredClone(created) }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.pathname === `/api/checklists/${CHECKLIST_1_ID}/items` && method === 'POST') {
        const ck = serverChecklists.find(c => c.id === CHECKLIST_1_ID)!
        const newItem = makeItem({
          id: ck.items.length === 0 ? ITEM_1_ID : ITEM_2_ID,
          checklistId: CHECKLIST_1_ID,
          content: body.content,
          isCompleted: false,
          position: ck.items.length,
        })
        ck.items.push(newItem)
        ck.totalItems = ck.items.length
        ck.completedItems = ck.items.filter(i => i.isCompleted).length
        ck.progressPercentage = Math.round((ck.completedItems / ck.totalItems) * 100)
        return new Response(
          JSON.stringify({
            data: {
              item: structuredClone(newItem),
              checklistSummary: {
                totalItems: ck.totalItems,
                completedItems: ck.completedItems,
                progressPercentage: ck.progressPercentage,
              },
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.pathname === `/api/checklist-items/${ITEM_1_ID}` && method === 'PATCH') {
        const ck = serverChecklists.find(c => c.id === CHECKLIST_1_ID)!
        const item = ck.items.find(i => i.id === ITEM_1_ID)!
        item.isCompleted = Boolean(body.isCompleted)
        ck.totalItems = ck.items.length
        ck.completedItems = ck.items.filter(i => i.isCompleted).length
        ck.progressPercentage = Math.round((ck.completedItems / ck.totalItems) * 100)
        return new Response(
          JSON.stringify({
            data: {
              item: structuredClone(item),
              checklistSummary: {
                totalItems: ck.totalItems,
                completedItems: ck.completedItems,
                progressPercentage: ck.progressPercentage,
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), {
        status: 404,
      })
    })

    const board = makeBoard('Member')
    const serverCard = { id: serverCardId, title: 'Thẻ từ máy chủ' }

    const firstRender = render(
      <CardDetailsModal board={board} card={serverCard} onClose={() => {}} />,
    )

    await screen.findByRole('button', { name: 'Checklist' })
    expect(screen.queryByText('Thẻ chưa có danh sách kiểm tra.')).toBeNull()

    // Tạo 2 checklist trên cùng thẻ
    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }))
    fireEvent.change(screen.getByLabelText('Tiêu đề Checklist'), {
      target: { value: 'Nghiệm thu PBI-015' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    await screen.findByRole('heading', { name: 'Nghiệm thu PBI-015' })

    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }))
    fireEvent.change(screen.getByLabelText('Tiêu đề Checklist'), {
      target: { value: 'Checklist Phụ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    await screen.findByRole('heading', { name: 'Checklist Phụ' })

    // Thêm 2 mục bằng Enter vào checklist thứ nhất
    const itemInput = screen.getByLabelText('Thêm mục vào Nghiệm thu PBI-015')
    fireEvent.change(itemInput, { target: { value: 'Mục 1' } })
    fireEvent.keyDown(itemInput, { key: 'Enter', code: 'Enter' })
    await screen.findByText('Mục 1')

    fireEvent.change(itemInput, { target: { value: 'Mục 2' } })
    fireEvent.keyDown(itemInput, { key: 'Enter', code: 'Enter' })
    await screen.findByText('Mục 2')

    // Tick mục 1 -> 50%
    const ck1Box = screen.getByLabelText('Checklist Nghiệm thu PBI-015')
    const item1Checkbox = within(ck1Box).getByRole('checkbox', { name: 'Mục 1' }) as HTMLInputElement
    fireEvent.click(item1Checkbox)
    await waitFor(() => {
      expect(item1Checkbox.checked).toBe(true)
      expect(within(ck1Box).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50')
    })

    // Đóng modal (unmount) rồi mở lại modal cho cùng Card từ server
    firstRender.unmount()

    const secondRender = render(
      <CardDetailsModal board={board} card={serverCard} onClose={() => {}} />,
    )

    await screen.findByRole('heading', { name: 'Nghiệm thu PBI-015' })
    await screen.findByRole('heading', { name: 'Checklist Phụ' })
    const reopenedCk1 = screen.getByLabelText('Checklist Nghiệm thu PBI-015')
    const reopenedCb1 = within(reopenedCk1).getByRole('checkbox', { name: 'Mục 1' }) as HTMLInputElement
    const reopenedCb2 = within(reopenedCk1).getByRole('checkbox', { name: 'Mục 2' }) as HTMLInputElement
    expect(reopenedCb1.checked).toBe(true)
    expect(reopenedCb2.checked).toBe(false)
    expect(within(reopenedCk1).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50')

    // Bỏ tick và kiểm tra tiến độ về 0%
    fireEvent.click(reopenedCb1)
    await waitFor(() => {
      expect(reopenedCb1.checked).toBe(false)
      expect(within(reopenedCk1).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0')
    })

    // Kiểm tra Observer chỉ xem được
    secondRender.rerender(
      <CardDetailsModal board={makeBoard('Observer')} card={serverCard} onClose={() => {}} />,
    )
    expect(screen.queryByRole('button', { name: 'Checklist' })).toBeTruthy()
    expect(screen.queryByLabelText('Tiêu đề Checklist')).toBeNull()
    expect(screen.queryByLabelText('Thêm mục vào Nghiệm thu PBI-015')).toBeNull()
    expect((within(reopenedCk1).getByRole('checkbox', { name: 'Mục 1' }) as HTMLInputElement).disabled).toBe(true)
    expect(fetchSpy).toHaveBeenCalled()
  })
})
