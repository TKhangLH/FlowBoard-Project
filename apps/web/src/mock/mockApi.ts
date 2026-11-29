import { mockAssigneeRequest } from './assignees'
import { canWriteComments, commentRequestSchema, getInitials, type CardCommentDto, type MentionSelection } from '../features/boards/comments/comment'
import { canEditDueDate, isDoneList, isOverdue } from '../features/boards/due-date/dueDate'
import { mockDueDateId } from './dueDateIds'
import { activityFixture } from './activityFixture'
import { canBoard, normalizeBoardRole } from '../features/board-permissions'
import { z } from 'zod'

interface MockWorkspace {
  id: string
  name: string
  slug: string
  description: string | null
  ownerId: string
  createdAt: string
  updatedAt: string
  role: 'OWNER' | 'ADMIN' | 'MEMBER'
  memberCount: number
  guestCount?: number
}

interface MockChecklistItem {
  id: string
  checklistId: string
  content: string
  isCompleted: boolean
  position: number
  createdAt: string
  updatedAt: string
}

interface MockChecklist {
  id: string
  cardId: string
  title: string
  position: number
  items: MockChecklistItem[]
  createdAt: string
  updatedAt: string
}

const mockUser = {
  id: 'mock-user-1',
  email: 'demo@flowboard.local',
  name: 'Người dùng Demo',
  avatarUrl: undefined as string | undefined,
  isEmailVerified: false,
}
const mockAccessToken = 'flowboard-local-mock-token'
let nextWorkspaceId = 1
let nextChecklistId = 1
let nextChecklistItemId = 1
// Dedicated synthetic Board membership for mention demos, including an Observer and duplicate names.
const mockMentionMembers = (boardId: string) => [
  { id: boardId + '-mention-admin', fullName: 'Admin User' },
  { id: boardId + '-mention-member', fullName: 'Member User' },
  { id: boardId + '-mention-b', fullName: 'Trần Thị B' },
  { id: boardId + '-mention-b2', fullName: 'Trần Thị B' },
  { id: boardId + '-mention-observer', fullName: 'Observer User' },
]
function mockMentions(boardId: string, content: string, selections: MentionSelection[] = []) {
  return selections.map(selection => {
    const member = mockMentionMembers(boardId).find(item => item.id === selection.userId)
    return { ...selection, userId: member?.id ?? null, displayName: content.slice(selection.start + 1, selection.end), isActive: Boolean(member) }
  })
}

let nextCommentId = 1
const mockChecklistsByCard = new Map<string, MockChecklist[]>()
const mockCommentsByCard = new Map<string, CardCommentDto[]>()

function computeProgress(totalItems: number, completedItems: number): number {
  if (!totalItems || totalItems <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((completedItems / totalItems) * 100)))
}

function toChecklistDto(ck: MockChecklist) {
  const totalItems = ck.items.length
  const completedItems = ck.items.filter(item => item.isCompleted).length
  return {
    id: ck.id,
    cardId: ck.cardId,
    title: ck.title,
    position: ck.position,
    totalItems,
    completedItems,
    progressPercentage: computeProgress(totalItems, completedItems),
    items: ck.items.map(item => ({ ...item })),
    createdAt: ck.createdAt,
    updatedAt: ck.updatedAt,
  }
}

const mockWorkspaces: MockWorkspace[] = [
  {
    id: 'ws-default-1',
    name: 'FlowBoard Demo',
    slug: 'flowboard-demo',
    description: 'Workspace mẫu để kiểm tra giao diện FlowBoard.',
    ownerId: mockUser.id,
    createdAt: '2026-10-25T08:00:00.000Z',
    updatedAt: '2026-10-25T08:00:00.000Z',
    role: 'OWNER',
    memberCount: 3,
    guestCount: 1,
  },
  {
    id: 'ws-default-2',
    name: 'Sprint Demo',
    slug: 'sprint-demo',
    description: 'Workspace mẫu thứ hai với dữ liệu Board khác.',
    ownerId: mockUser.id,
    createdAt: '2026-10-27T10:00:00.000Z',
    updatedAt: '2026-10-27T10:00:00.000Z',
    role: 'MEMBER',
    memberCount: 2,
    guestCount: 0,
  },
]

interface MockArchivedBoard {
  id: string
  workspaceId: string
  name: string
  description: string | null
  isArchived: boolean
  role: 'Admin' | 'Member' | 'Observer'
  createdAt: string
  updatedAt: string
}

const mockArchivedBoardsByWorkspace = new Map<string, MockArchivedBoard[]>([
  [
    'ws-default-1',
    [
      {
        id: 'board-archived-demo-1',
        workspaceId: 'ws-default-1',
        name: 'Dự án Cũ (Sprint 1-2)',
        description: 'Bảng đã hoàn thành các giai đoạn trước',
        isArchived: true,
        role: 'Admin',
        createdAt: '2026-09-01T08:00:00.000Z',
        updatedAt: '2026-10-20T17:00:00.000Z',
      },
    ],
  ],
])

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function successResponse(data: unknown, status = 200, message?: string): Response {
  return jsonResponse({ data, ...(message ? { message } : {}) }, status)
}

function errorResponse(code: string, message: string, status: number, details?: unknown): Response {
  return jsonResponse({
    error: { code, message, ...(details === undefined ? {} : { details }) },
  }, status)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseBody(body: BodyInit | null | undefined): unknown {
  if (typeof body !== 'string') return null
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

async function findCommentBoard(cardId: string) {
  const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
  return useBoardStore.getState().boards.find(board =>
    board.lists.some(list => list.cards.some(card => card.id === cardId)),
  )
}

export async function mockApiRequest(path: string, init: RequestInit): Promise<Response> {
  const url = new URL(path, 'http://localhost')
  if (url.pathname === '/api/search' && (init.method ?? 'GET') === 'GET') {
    init.signal?.throwIfAborted()
    if (!new Headers(init.headers).get('Authorization')) return errorResponse('UNAUTHENTICATED', 'Bạn cần đăng nhập.', 401)
    const allowed = new Set(['q', 'type', 'boardId', 'page', 'limit'])
    if ([...url.searchParams.keys()].some(key => !allowed.has(key) || url.searchParams.getAll(key).length !== 1)
      || ['page', 'limit'].some(key => url.searchParams.has(key) && !/^[1-9][0-9]*$/.test(url.searchParams.get(key)!))) {
      return errorResponse('VALIDATION_ERROR', 'Tham số tìm kiếm không hợp lệ.', 400)
    }
    const { searchInputSchema } = await import('../features/search/searchSchema')
    const { searchFixture } = await import('../features/search/mock/searchFixture')
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    const parsed = searchInputSchema.safeParse({
      q: url.searchParams.get('q'), type: url.searchParams.get('type') ?? 'all',
      page: Number(url.searchParams.get('page') ?? 1), limit: Number(url.searchParams.get('limit') ?? 20),
      ...(url.searchParams.has('boardId') ? { boardId: url.searchParams.get('boardId') } : {}),
    })
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Tham số tìm kiếm không hợp lệ.', 400)
    init.signal?.throwIfAborted()
    return successResponse(searchFixture(useBoardStore.getState().boards, parsed.data))
  }
  const tableMatch = /^\/api\/boards\/([^/]+)\/cards$/.exec(url.pathname)
  if (tableMatch && (init.method ?? 'GET') === 'GET') {
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    const board = useBoardStore.getState().boards.find(item => item.id === decodeURIComponent(tableMatch[1]))
    if (!board) return Response.json({ error: { message: 'Không tìm thấy Board.' } }, { status: 404 })
    const limit = Number(url.searchParams.get('limit') ?? 50)
    const offset = Number(url.searchParams.get('offset') ?? 0)
    let cards = board.lists.flatMap(list => list.cards.map(card => ({
      id: mockDueDateId(card.id), title: card.title,
      ...(url.searchParams.get('includeDescription') === 'true' ? { description: card.description ?? null } : {}),
      listId: mockDueDateId(list.id), listTitle: list.title, position: card.position ?? 'a0',
      dueDate: card.dueDate ?? null,
      assignees: (card.assignees ?? []).map(person => ({ userId: mockDueDateId(person.id), fullName: person.fullName })),
      labels: (board.labels ?? []).filter(label => card.labelIds?.includes(label.id))
        .map(label => ({ ...label, id: mockDueDateId(label.id) })),
    })))
    const q = url.searchParams
    const now = Date.now()
    cards = cards.filter(card => {
      if (q.get('listId') && card.listId !== q.get('listId')) return false
      const assignee = q.get('assigneeId')
      if (assignee && (assignee === 'unassigned' ? card.assignees.length > 0 : !card.assignees.some(person => person.userId === assignee))) return false
      const label = q.get('labelId')
      if (label && (label === 'unlabeled' ? card.labels.length > 0 : !card.labels.some(item => item.id === label))) return false
      switch (q.get('dueDateFilter')) {
        case 'no_due_date': return card.dueDate === null
        case 'has_due_date': return card.dueDate !== null
        case 'overdue': return isOverdue(card.dueDate, isDoneList({ id: card.listId, title: card.listTitle, cards: [] }), now)
        case 'upcoming': return card.dueDate !== null && Date.parse(card.dueDate) >= now
        default: return true
      }
    })
    if (q.get('sortBy')) {
      const listOrder = new Map(board.lists.map((list, index) => [mockDueDateId(list.id), index]))
      cards.sort((a, b) => {
        if (q.get('groupBy') === 'list' && a.listId !== b.listId) return listOrder.get(a.listId)! - listOrder.get(b.listId)!
        const direction = q.get('sortDirection') === 'desc' ? -1 : 1
        if (q.get('sortBy') === 'title') return a.title.toLowerCase().localeCompare(b.title.toLowerCase()) * direction
        if (a.dueDate === null) return b.dueDate === null ? 0 : 1
        if (b.dueDate === null) return -1
        return (Date.parse(a.dueDate) - Date.parse(b.dueDate)) * direction
      })
    }
    // Pagination belongs to this mock server boundary, never to TableView.
    return Response.json({ data: { cards: cards.slice(offset, offset + limit),
      nextOffset: offset + limit < cards.length ? offset + limit : null } })
  }
  const method = (init.method ?? 'GET').toUpperCase()
  const cardCopyMatch = url.pathname.match(/^\/api\/cards\/([^/]+)\/copy$/)
  if (cardCopyMatch && method === 'POST') {
    if (!new Headers(init.headers).get('Authorization')) return errorResponse('UNAUTHENTICATED', 'Bạn cần đăng nhập.', 401)
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    const sourceId = decodeURIComponent(cardCopyMatch[1])
    const parsed = z.object({ boardId: z.string(), listId: z.string(), title: z.string().trim().min(1).max(255),
      index: z.number().int().min(0).max(500), keepComments: z.boolean() }).safeParse(parseBody(init.body))
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Dữ liệu sao chép không hợp lệ.', 400)
    const input = parsed.data
    const source = await findCommentBoard(sourceId)
    const card = source?.lists.filter(list => !list.isArchived).flatMap(list => list.cards).find(item => item.id === sourceId && !item.isArchived)
    const target = useBoardStore.getState().getBoardById(input.boardId)
    const list = target?.lists.find(item => item.id === input.listId && !item.isArchived)
    if (!card || !source || !target || target.isArchived || !canBoard(normalizeBoardRole(target.role), 'card:create')) {
      return errorResponse('FORBIDDEN', 'Không đủ quyền sao chép thẻ.', 403)
    }
    if (!list) return errorResponse('LIST_NOT_FOUND', 'Không tìm thấy danh sách đích.', 404)
    if (list.cards.length >= 500) return errorResponse('CARD_LIMIT_REACHED', 'Danh sách đã đạt số lượng thẻ tối đa.', 409)
    const id = crypto.randomUUID()
    if (input.keepComments) mockCommentsByCard.set(id, (mockCommentsByCard.get(sourceId) ?? []).map(comment => ({
      ...comment, id: crypto.randomUUID(), cardId: id, mentions: source.id === target.id ? comment.mentions : [],
    })))
    return successResponse({ id, listId: input.listId, title: input.title, description: card.description ?? null,
      dueDate: card.dueDate ?? null, labelIds: source.id === target.id ? card.labelIds ?? [] : [] }, 201)
  }
  const assigneeResponse = await mockAssigneeRequest(url.pathname, init)
  if (assigneeResponse) return assigneeResponse

  const activitiesMatch = /^\/api\/cards\/([^/]+)\/activities$/.exec(url.pathname)
  if (activitiesMatch && method === 'GET') {
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    if (!new Headers(init.headers).get('Authorization')) return errorResponse('UNAUTHENTICATED', 'Bạn cần đăng nhập.', 401)
    const limit = url.searchParams.get('limit') ?? '50'
    if (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100
      || [...url.searchParams.keys()].some(key => key !== 'limit')
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(activitiesMatch[1])) {
      return errorResponse('VALIDATION_ERROR', 'Tham số nhật ký không hợp lệ.', 400)
    }
    const board = useBoardStore.getState().boards.find(item => item.lists.some(list => list.cards.some(card => mockDueDateId(card.id) === activitiesMatch[1])))
    if (!board) return errorResponse('CARD_NOT_FOUND', 'Không tìm thấy thẻ.', 404)
    if (!['Admin', 'Member', 'Observer'].includes(board.role ?? '')) return errorResponse('FORBIDDEN', 'Bạn không có quyền xem nhật ký.', 403)
    return successResponse(activitiesMatch[1] === mockDueDateId('mvp-c1') ? activityFixture(activitiesMatch[1]).slice(0, Number(limit)) : [])
  }

  const dueDateMatch = /^\/api\/cards\/([^/]+)\/due-date$/.exec(url.pathname)
  if (dueDateMatch && method === 'PATCH') {
    // Resolve lazily to avoid api -> mock -> auth/store initialization cycles.
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    const { dueDateRequestSchema, dueDateCardSchema } = await import('../features/boards/due-date/dueDateApi')
    if (!new Headers(init.headers).get('Authorization')) return errorResponse('UNAUTHENTICATED', 'Bạn cần đăng nhập.', 401)
    if (!dueDateCardSchema.shape.id.safeParse(dueDateMatch[1]).success) return errorResponse('VALIDATION_ERROR', 'Mã thẻ không hợp lệ.', 400)
    const parsed = dueDateRequestSchema.safeParse(parseBody(init.body))
    if (!parsed.success || url.search) return errorResponse('VALIDATION_ERROR', 'Định dạng ngày giờ không hợp lệ.', 400)
    const board = useBoardStore.getState().boards.find(item => item.lists.some(list => list.cards.some(card => mockDueDateId(card.id) === dueDateMatch[1])))
    if (!board) return errorResponse('CARD_NOT_FOUND', 'Không tìm thấy thẻ.', 404)
    if (!canEditDueDate(board)) return errorResponse('FORBIDDEN', 'Bạn không có quyền thay đổi hạn chót.', 403)
    const list = board.lists.find(item => item.cards.some(card => mockDueDateId(card.id) === dueDateMatch[1]))!
    const card = list.cards.find(item => mockDueDateId(item.id) === dueDateMatch[1])!
    const now = new Date().toISOString()
    // Simulated response only. The data boundary commits after validation.
    return successResponse({ id: dueDateMatch[1], listId: mockDueDateId(list.id), title: card.title,
      position: 'a0', dueDate: parsed.data.dueDate,
      isOverdue: isOverdue(parsed.data.dueDate, isDoneList(list), Date.now()), createdAt: now, updatedAt: now })
  }

  if (url.pathname === '/api/auth/register' && method === 'POST') {
    const body = parseBody(init.body)
    if (isRecord(body) && typeof body.email === 'string') {
      const normalizedEmail = body.email.trim().toLowerCase()
      if (normalizedEmail === 'existing@example.com') {
        return errorResponse('EMAIL_ALREADY_EXISTS', 'Email này đã được sử dụng. Bạn có muốn đăng nhập không?', 409)
      }
      const fullName = typeof body.fullName === 'string'
        ? body.fullName.trim()
        : typeof body.name === 'string'
          ? body.name.trim()
          : 'Người dùng mới'
      const newUser = {
        id: `mock-user-${Date.now()}`,
        email: normalizedEmail,
        name: fullName,
        isEmailVerified: false,
      }
      return successResponse({ user: newUser, accessToken: mockAccessToken }, 201)
    }
    return errorResponse('VALIDATION_ERROR', 'Dữ liệu đăng ký không hợp lệ.', 400)
  }

  if (url.pathname === '/api/auth/login' && method === 'POST') {
    const body = parseBody(init.body)
    if (
      isRecord(body) &&
      body.email === mockUser.email &&
      body.password === 'demo123'
    ) {
      return successResponse({ user: mockUser, accessToken: mockAccessToken })
    }
    return errorResponse('UNAUTHENTICATED', 'Email hoặc mật khẩu không hợp lệ.', 401)
  }

  if (url.pathname === '/api/auth/refresh' && method === 'POST') {
    return successResponse({ accessToken: mockAccessToken })
  }

  if (url.pathname === '/api/auth/logout' && method === 'POST') {
    return successResponse(null, 200, 'Đăng xuất thành công.')
  }

  // [PBI-044] Email Verification Mock Endpoints
  if (
    (url.pathname === '/api/auth/verify-email' || url.pathname === '/auth/verify-email') &&
    method === 'POST'
  ) {
    const body = parseBody(init.body)
    const token = isRecord(body) && typeof body.token === 'string' ? body.token.trim() : ''
    if (!token || token === 'invalid-token' || token === 'expired-token') {
      return errorResponse(
        'VALIDATION_ERROR',
        'Token xác minh email không hợp lệ hoặc đã hết hạn.',
        400
      )
    }
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const currentUser = useAuthStore.getState().user ?? mockUser
    useAuthStore.setState({ user: { ...currentUser, isEmailVerified: true } })
    return successResponse({ verified: true }, 200, 'Xác minh email thành công.')
  }

  if (
    (url.pathname === '/api/auth/resend-verification' ||
      url.pathname === '/auth/resend-verification') &&
    method === 'POST'
  ) {
    return successResponse(
      null,
      200,
      'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.'
    )
  }

  // [PBI-043] User Profile Mock Endpoints
  if (url.pathname === '/api/users/me' && method === 'GET') {
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const activeUser = useAuthStore.getState().user ?? mockUser
    return successResponse({
      id: activeUser.id,
      email: activeUser.email,
      fullName: activeUser.name,
      name: activeUser.name,
      avatarUrl: activeUser.avatarUrl ?? null,
      isEmailVerified: activeUser.isEmailVerified ?? false,
      createdAt: '2026-10-25T08:00:00.000Z',
      updatedAt: new Date().toISOString(),
    })
  }

  if (url.pathname === '/api/users/me' && method === 'PATCH') {
    const body = parseBody(init.body)
    const newName = isRecord(body)
      ? typeof body.fullName === 'string'
        ? body.fullName.trim()
        : typeof body.name === 'string'
          ? body.name.trim()
          : ''
      : ''
    if (!newName) {
      return errorResponse('VALIDATION_ERROR', 'Tên hiển thị không được để trống', 400)
    }
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const currentUser = useAuthStore.getState().user ?? mockUser
    const updatedUser = { ...currentUser, name: newName }
    useAuthStore.setState({ user: updatedUser })
    return successResponse({
      id: updatedUser.id,
      email: updatedUser.email,
      fullName: newName,
      name: newName,
      avatarUrl: updatedUser.avatarUrl ?? null,
      isEmailVerified: updatedUser.isEmailVerified ?? false,
    })
  }

  if (
    (url.pathname === '/api/users/me/password' ||
      url.pathname === '/api/users/me/change-password') &&
    (method === 'PATCH' || method === 'POST')
  ) {
    const body = parseBody(init.body)
    if (
      !isRecord(body) ||
      typeof body.oldPassword !== 'string' ||
      typeof body.newPassword !== 'string'
    ) {
      return errorResponse('VALIDATION_ERROR', 'Dữ liệu không hợp lệ', 400)
    }
    if (body.oldPassword !== 'demo123' && body.oldPassword !== 'OldPass@123') {
      return errorResponse('INVALID_CREDENTIALS', 'Mật khẩu cũ không đúng', 400)
    }
    if (body.newPassword !== body.confirmPassword) {
      return errorResponse(
        'VALIDATION_ERROR',
        'Mật khẩu mới và xác nhận mật khẩu không khớp',
        400
      )
    }
    return successResponse({ accessToken: `mock-rotated-token-${Date.now()}` })
  }

  if (url.pathname === '/api/users/me/avatar' && method === 'POST') {
    const body = parseBody(init.body)
    const dataUrl = isRecord(body)
      ? typeof body.dataUrl === 'string'
        ? body.dataUrl
        : typeof body.avatar === 'string'
          ? body.avatar
          : null
      : null
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const currentUser = useAuthStore.getState().user ?? mockUser
    const updatedUser = { ...currentUser, avatarUrl: dataUrl ?? undefined }
    useAuthStore.setState({ user: updatedUser })
    return successResponse({
      id: updatedUser.id,
      email: updatedUser.email,
      fullName: updatedUser.name,
      name: updatedUser.name,
      avatarUrl: dataUrl,
      isEmailVerified: updatedUser.isEmailVerified ?? false,
    })
  }

  if (url.pathname === '/api/users/me/avatar' && method === 'DELETE') {
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const currentUser = useAuthStore.getState().user ?? mockUser
    const updatedUser = { ...currentUser, avatarUrl: undefined }
    useAuthStore.setState({ user: updatedUser })
    return successResponse({
      id: updatedUser.id,
      email: updatedUser.email,
      fullName: updatedUser.name,
      name: updatedUser.name,
      avatarUrl: null,
      isEmailVerified: updatedUser.isEmailVerified ?? false,
    })
  }

  if (url.pathname === '/api/workspaces' && method === 'GET') {
    return successResponse({ memberWorkspaces: mockWorkspaces, guestWorkspaces: [] }, 200, 'Lấy danh sách Workspace thành công')
  }

  if (url.pathname === '/api/workspaces' && method === 'POST') {
    const body = parseBody(init.body)
    if (
      !isRecord(body) ||
      typeof body.name !== 'string' ||
      typeof body.slug !== 'string'
    ) {
      return errorResponse('VALIDATION_ERROR', 'Dữ liệu Workspace không hợp lệ.', 400)
    }

    const now = new Date().toISOString()
    const workspace: MockWorkspace = {
      id: `ws-mock-${nextWorkspaceId++}`,
      name: body.name,
      slug: body.slug,
      description: typeof body.description === 'string' ? body.description : null,
      ownerId: mockUser.id,
      createdAt: now,
      updatedAt: now,
      role: 'OWNER',
      memberCount: 1,
      guestCount: 0,
    }
    mockWorkspaces.unshift(workspace)
    return successResponse(workspace, 201, 'Tạo Workspace thành công')
  }

  const cardChecklistsMatch = url.pathname.match(/^\/api\/cards\/([^/]+)\/checklists$/)
  if (cardChecklistsMatch && method === 'GET') {
    const cardId = decodeURIComponent(cardChecklistsMatch[1])
    const list = (mockChecklistsByCard.get(cardId) ?? []).map(toChecklistDto)
    const totalItems = list.reduce((sum, ck) => sum + ck.totalItems, 0)
    const completedItems = list.reduce((sum, ck) => sum + ck.completedItems, 0)
    return successResponse({
      cardId,
      summary: {
        totalChecklists: list.length,
        totalItems,
        completedItems,
        progressPercentage: computeProgress(totalItems, completedItems),
      },
      checklists: list,
    })
  }

  if (cardChecklistsMatch && method === 'POST') {
    const cardId = decodeURIComponent(cardChecklistsMatch[1])
    const body = parseBody(init.body)
    const rawTitle = isRecord(body) && typeof body.title === 'string' ? body.title.trim() : ''
    if (!rawTitle || rawTitle.length > 255) {
      return errorResponse('VALIDATION_ERROR', 'Tiêu đề không hợp lệ.', 400)
    }
    const existing = mockChecklistsByCard.get(cardId) ?? []
    const now = new Date().toISOString()
    const created: MockChecklist = {
      id: `ck-mock-${nextChecklistId++}`,
      cardId,
      title: rawTitle,
      position: existing.length,
      items: [],
      createdAt: now,
      updatedAt: now,
    }
    mockChecklistsByCard.set(cardId, [...existing, created])
    return successResponse(toChecklistDto(created), 201)
  }

  const checklistItemsMatch = url.pathname.match(/^\/api\/checklists\/([^/]+)\/items$/)
  if (checklistItemsMatch && method === 'POST') {
    const checklistId = decodeURIComponent(checklistItemsMatch[1])
    const body = parseBody(init.body)
    const rawContent = isRecord(body) && typeof body.content === 'string' ? body.content.trim() : ''
    if (!rawContent || rawContent.length > 500) {
      return errorResponse('VALIDATION_ERROR', 'Nội dung mục không hợp lệ.', 400)
    }
    for (const checklists of mockChecklistsByCard.values()) {
      const target = checklists.find(ck => ck.id === checklistId)
      if (target) {
        const now = new Date().toISOString()
        const item: MockChecklistItem = {
          id: `cki-mock-${nextChecklistItemId++}`,
          checklistId,
          content: rawContent,
          isCompleted: false,
          position: target.items.length,
          createdAt: now,
          updatedAt: now,
        }
        target.items.push(item)
        target.updatedAt = now
        const dto = toChecklistDto(target)
        return successResponse(
          {
            item: { ...item },
            checklistSummary: {
              totalItems: dto.totalItems,
              completedItems: dto.completedItems,
              progressPercentage: dto.progressPercentage,
            },
          },
          201,
        )
      }
    }
    return errorResponse('CHECKLIST_NOT_FOUND', 'Không tìm thấy danh sách kiểm tra.', 404)
  }

  const checklistItemMatch = url.pathname.match(/^\/api\/checklist-items\/([^/]+)$/)
  if (checklistItemMatch && method === 'PATCH') {
    const itemId = decodeURIComponent(checklistItemMatch[1])
    const body = parseBody(init.body)
    if (!isRecord(body) || (typeof body.isCompleted !== 'boolean' && typeof body.content !== 'string')) {
      return errorResponse('VALIDATION_ERROR', 'Dữ liệu cập nhật không hợp lệ.', 400)
    }
    for (const checklists of mockChecklistsByCard.values()) {
      for (const ck of checklists) {
        const item = ck.items.find(candidate => candidate.id === itemId)
        if (item) {
          const now = new Date().toISOString()
          if (typeof body.isCompleted === 'boolean') item.isCompleted = body.isCompleted
          if (typeof body.content === 'string') item.content = body.content.trim()
          item.updatedAt = now
          ck.updatedAt = now
          const dto = toChecklistDto(ck)
          return successResponse({
            item: { ...item },
            checklistSummary: {
              totalItems: dto.totalItems,
              completedItems: dto.completedItems,
              progressPercentage: dto.progressPercentage,
            },
          })
        }
      }
    }
    return errorResponse('CHECKLIST_ITEM_NOT_FOUND', 'Không tìm thấy mục kiểm tra.', 404)
  }

  const suggestionsMatch = url.pathname.match(/^\/api\/cards\/([^/]+)\/mention-suggestions$/)
  const cardCommentsMatch = url.pathname.match(/^\/api\/cards\/([^/]+)\/comments$/)
  const commentItemMatch = url.pathname.match(/^\/api\/comments\/([^/]+)$/)
  if (cardCommentsMatch || commentItemMatch || suggestionsMatch) {
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    if (!useAuthStore.getState().user || !new Headers(init.headers).get('Authorization')) {
      return errorResponse('UNAUTHENTICATED', 'Bạn cần đăng nhập.', 401)
    }
  }

  if (suggestionsMatch && method === 'GET') {
    const board = await findCommentBoard(decodeURIComponent(suggestionsMatch[1]))
    if (!board) return errorResponse('CARD_NOT_FOUND', 'Không tìm thấy thẻ.', 404)
    if (!canWriteComments(board)) return errorResponse('FORBIDDEN', 'Bạn không có quyền gợi ý mention.', 403)
    const query = (url.searchParams.get('q') ?? '').trim()
    if (query.length > 100) return errorResponse('VALIDATION_ERROR', 'Từ khóa quá dài.', 400)
    return successResponse(mockMentionMembers(board.id).filter(member => member.fullName.toLocaleLowerCase().includes(query.toLocaleLowerCase())))
  }

  if (cardCommentsMatch && method === 'GET') {
    const cardId = decodeURIComponent(cardCommentsMatch[1])
    const board = await findCommentBoard(cardId)
    if (!board) return errorResponse('CARD_NOT_FOUND', 'Không tìm thấy thẻ.', 404)
    const list = (mockCommentsByCard.get(cardId) ?? []).map(item => ({
      ...item,
      author: { ...item.author },
    }))
    return successResponse(list)
  }

  if (cardCommentsMatch && method === 'POST') {
    const cardId = decodeURIComponent(cardCommentsMatch[1])
    const board = await findCommentBoard(cardId)
    if (!board) return errorResponse('CARD_NOT_FOUND', 'Không tìm thấy thẻ.', 404)
    if (!canWriteComments(board)) return errorResponse('FORBIDDEN', 'Bạn không có quyền gửi bình luận.', 403)
    const body = commentRequestSchema.safeParse(parseBody(init.body))
    if (!body.success) {
      return errorResponse('VALIDATION_ERROR', 'Nội dung bình luận không hợp lệ.', 400)
    }
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const activeUser = useAuthStore.getState().user!
    const fullName = activeUser.name || activeUser.email.split('@')[0]
    const now = new Date().toISOString()
    const created: CardCommentDto = {
      id: `cmt-mock-${nextCommentId++}`,
      cardId,
      content: body.data.content,
      mentions: mockMentions(board.id, body.data.content, body.data.mentions),
      isEdited: false,
      createdAt: now,
      updatedAt: now,
      author: {
        id: activeUser.id,
        fullName,
        email: activeUser.email,
        avatarUrl: activeUser.avatarUrl ?? null,
        initials: getInitials(fullName || activeUser.email),
      },
    }
    const existing = mockCommentsByCard.get(cardId) ?? []
    mockCommentsByCard.set(cardId, [...existing, created])
    return successResponse({ ...created, author: { ...created.author } }, 201)
  }

  if (commentItemMatch && method === 'PATCH') {
    const commentId = decodeURIComponent(commentItemMatch[1])
    const body = commentRequestSchema.safeParse(parseBody(init.body))
    if (!body.success) {
      return errorResponse('VALIDATION_ERROR', 'Nội dung bình luận không hợp lệ.', 400)
    }
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const activeUserId = useAuthStore.getState().user!.id
    for (const comments of mockCommentsByCard.values()) {
      const target = comments.find(item => item.id === commentId)
      if (target) {
        const board = await findCommentBoard(target.cardId)
        if (!board) return errorResponse('CARD_NOT_FOUND', 'Không tìm thấy thẻ.', 404)
        if (!canWriteComments(board)) return errorResponse('FORBIDDEN', 'Bạn không có quyền chỉnh sửa bình luận.', 403)
        if (target.author.id !== activeUserId) {
          return errorResponse('FORBIDDEN', 'Bạn không có quyền chỉnh sửa bình luận này.', 403)
        }
        target.mentions = mockMentions(board.id, body.data.content, body.data.mentions)
        target.content = body.data.content
        target.isEdited = true
        target.updatedAt = new Date().toISOString()
        return successResponse({ ...target, author: { ...target.author } })
      }
    }
    return errorResponse('COMMENT_NOT_FOUND', 'Không tìm thấy bình luận.', 404)
  }

  if (commentItemMatch && method === 'DELETE') {
    const commentId = decodeURIComponent(commentItemMatch[1])
    const { useAuthStore } = await import('../features/auth/stores/useAuthStore')
    const activeUserId = useAuthStore.getState().user!.id
    for (const [cardId, comments] of mockCommentsByCard.entries()) {
      const target = comments.find(item => item.id === commentId)
      if (target) {
        const board = await findCommentBoard(cardId)
        if (!board) return errorResponse('CARD_NOT_FOUND', 'Không tìm thấy thẻ.', 404)
        if (!canWriteComments(board)) return errorResponse('FORBIDDEN', 'Bạn không có quyền xóa bình luận.', 403)
        // Mock covers only the UI own-comment flow. BE also allows Admin to
        // delete another author's comment; this mock does not model that right.
        if (target.author.id !== activeUserId) {
          return errorResponse('FORBIDDEN', 'Bạn không có quyền xóa bình luận này.', 403)
        }
        mockCommentsByCard.set(
          cardId,
          comments.filter(item => item.id !== commentId),
        )
        return successResponse({ success: true }, 200, 'Đã xóa bình luận thành công.')
      }
    }
    return errorResponse('COMMENT_NOT_FOUND', 'Không tìm thấy bình luận.', 404)
  }

  // [PBI-040] Mock API endpoints for Board Archive / Restore / Permanent Delete
  const workspaceBoardsMatch = url.pathname.match(/^\/api\/workspaces\/([^/]+)\/boards$/)
  if (workspaceBoardsMatch && method === 'GET' && url.searchParams.get('archived') === 'true') {
    const workspaceId = decodeURIComponent(workspaceBoardsMatch[1])
    const list = mockArchivedBoardsByWorkspace.get(workspaceId) ?? []
    return successResponse(list)
  }

  const boardArchiveMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/archive$/)
  if (boardArchiveMatch && method === 'PATCH') {
    const boardId = decodeURIComponent(boardArchiveMatch[1])
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    const board = useBoardStore.getState().boards.find((b) => b.id === boardId)
    const name = board?.name ?? 'Bảng Demo'
    const workspaceId = board?.workspaceId ?? 'ws-default-1'
    const now = new Date().toISOString()
    const archivedItem: MockArchivedBoard = {
      id: boardId,
      workspaceId,
      name,
      description: board?.description ?? null,
      isArchived: true,
      role: 'Admin',
      createdAt: board?.createdAt ?? now,
      updatedAt: now,
    }
    const currentList = mockArchivedBoardsByWorkspace.get(workspaceId) ?? []
    mockArchivedBoardsByWorkspace.set(workspaceId, [...currentList.filter(b => b.id !== boardId), archivedItem])
    useBoardStore.setState(state => ({
      boards: state.boards.filter(b => b.id !== boardId),
    }))
    return successResponse({
      id: boardId,
      workspaceId,
      name,
      isArchived: true,
      activity: `Admin User đã lưu trữ Board '${name}'`,
    })
  }

  const boardRestoreMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/restore$/)
  if (boardRestoreMatch && method === 'PATCH') {
    const boardId = decodeURIComponent(boardRestoreMatch[1])
    let restoredBoard: MockArchivedBoard | undefined
    for (const [wsId, list] of mockArchivedBoardsByWorkspace.entries()) {
      const found = list.find(b => b.id === boardId)
      if (found) {
        restoredBoard = found
        mockArchivedBoardsByWorkspace.set(wsId, list.filter(b => b.id !== boardId))
        break
      }
    }
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    const name = restoredBoard?.name ?? 'Bảng Demo'
    const workspaceId = restoredBoard?.workspaceId ?? 'ws-default-1'
    if (restoredBoard) {
      useBoardStore.setState(state => ({
        boards: [
          ...state.boards,
          {
            id: restoredBoard!.id,
            workspaceId: restoredBoard!.workspaceId,
            name: restoredBoard!.name,
            description: restoredBoard!.description ?? undefined,
            role: restoredBoard!.role,
            isArchived: false,
            lists: [],
          },
        ],
      }))
    }
    return successResponse({
      id: boardId,
      workspaceId,
      name,
      isArchived: false,
      activity: `Admin User đã khôi phục Board '${name}'`,
    })
  }

  const boardDeleteMatch = url.pathname.match(/^\/api\/boards\/([^/]+)$/)
  if (boardDeleteMatch && method === 'DELETE') {
    const boardId = decodeURIComponent(boardDeleteMatch[1])
    const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
    const board = useBoardStore.getState().boards.find((b) => b.id === boardId)
    const name = board?.name ?? 'Bảng Demo'
    useBoardStore.setState(state => ({
      boards: state.boards.filter(b => b.id !== boardId),
    }))
    for (const [wsId, list] of mockArchivedBoardsByWorkspace.entries()) {
      mockArchivedBoardsByWorkspace.set(wsId, list.filter(b => b.id !== boardId))
    }
    return successResponse({
      id: boardId,
      deleted: true,
      activity: `Admin User đã xóa vĩnh viễn Board '${name}'`,
    })
  }

  return errorResponse(
    'NOT_IMPLEMENTED',
    `Mock API chưa hỗ trợ endpoint ${method} ${url.pathname}.`,
    501,
  )
}
