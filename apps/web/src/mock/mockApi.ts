import { canEditDueDate, isDoneList, isOverdue } from '../features/boards/due-date/dueDate'
import { mockDueDateId } from './dueDateIds'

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
}

const mockUser = {
  id: 'mock-user-1',
  email: 'demo@flowboard.local',
  name: 'Người dùng Demo',
  isEmailVerified: false,
}
const mockAccessToken = 'flowboard-local-mock-token'
let nextWorkspaceId = 1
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
  },
]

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

export async function mockApiRequest(path: string, init: RequestInit): Promise<Response> {
  const url = new URL(path, 'http://localhost')
  const method = (init.method ?? 'GET').toUpperCase()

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

  if (url.pathname === '/api/workspaces' && method === 'GET') {
    return successResponse(mockWorkspaces, 200, 'Lấy danh sách Workspace thành công')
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
    }
    mockWorkspaces.unshift(workspace)
    return successResponse(workspace, 201, 'Tạo Workspace thành công')
  }

  return errorResponse(
    'NOT_IMPLEMENTED',
    `Mock API chưa hỗ trợ endpoint ${method} ${url.pathname}.`,
    501,
  )
}
