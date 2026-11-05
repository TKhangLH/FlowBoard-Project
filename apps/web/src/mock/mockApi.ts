import { canEditDueDate, isDoneList, isOverdue } from '../features/boards/due-date/dueDate'
import { mockDueDateId } from './dueDateIds'
import { activityFixture } from './activityFixture'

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
  isEmailVerified: false,
}
const mockAccessToken = 'flowboard-local-mock-token'
let nextWorkspaceId = 1
let nextChecklistId = 1
let nextChecklistItemId = 1
const mockChecklistsByCard = new Map<string, MockChecklist[]>()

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

  return errorResponse(
    'NOT_IMPLEMENTED',
    `Mock API chưa hỗ trợ endpoint ${method} ${url.pathname}.`,
    501,
  )
}
