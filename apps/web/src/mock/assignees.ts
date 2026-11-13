import type { AssignableMember } from '../features/boards/types/board.types'
import { mockDueDateId } from './dueDateIds'

// Synthetic members scoped to each Board; never a workspace/global user list.
export const mockAssignableMembers = (boardId: string): AssignableMember[] => [
  { id: `${boardId}-member-a`, fullName: 'Nguyễn Văn A', email: 'a@example.test', avatarUrl: null, initials: 'NA', role: 'Member' },
  { id: `${boardId}-member-b`, fullName: 'Trần Thị B', email: 'b@example.test', avatarUrl: null, initials: 'TB', role: 'Member' },
]

export async function mockAssigneeRequest(path: string, init: RequestInit): Promise<Response | null> {
  const memberMatch = /^\/api\/boards\/([^/]+)\/assignable-members$/.exec(path)
  const cardMatch = /^\/api\/cards\/([^/]+)\/assignees(?:\/([^/]+))?$/.exec(path)
  if (!memberMatch && !cardMatch) return null
  const { useBoardStore } = await import('../features/boards/stores/useBoardStore')
  const { canAssignMembers } = await import('../features/boards/assignees/assigneeData')
  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
  if (!new Headers(init.headers).get('Authorization')) return respond({ message: 'Bạn cần đăng nhập.' }, 401)
  const boards = useBoardStore.getState().boards
  const board = memberMatch ? boards.find(item => item.id === decodeURIComponent(memberMatch[1]))
    : boards.find(item => item.lists.some(list => list.cards.some(card => card.id === decodeURIComponent(cardMatch![1]) || mockDueDateId(card.id) === decodeURIComponent(cardMatch![1]))))
  if (!board) return respond({ message: 'Không tìm thấy Board hoặc thẻ.' }, 404)
  const members = mockAssignableMembers(board.id)
  const method = (init.method ?? 'GET').toUpperCase()
  if (memberMatch && method === 'GET') return respond({ data: members })
  if (!canAssignMembers(board)) return respond({ message: 'Bạn không có quyền phân công thành viên.' }, 403)
  const card = board.lists.flatMap(list => list.cards).find(item => item.id === decodeURIComponent(cardMatch![1]) || mockDueDateId(item.id) === decodeURIComponent(cardMatch![1]))!
  const uuidRequest = card.id !== decodeURIComponent(cardMatch![1])
  let assignees = card.assignees ?? []
  if (cardMatch?.[2] && method === 'DELETE') {
    assignees = assignees.filter(member => member.id !== decodeURIComponent(cardMatch[2]) && mockDueDateId(member.id) !== decodeURIComponent(cardMatch[2]))
  } else if (cardMatch && !cardMatch[2] && method === 'POST') {
    let body: unknown
    try { body = JSON.parse(String(init.body)) } catch { return respond({ message: 'Dữ liệu không hợp lệ.' }, 400) }
    const userIds = (body as { userIds?: unknown } | null)?.userIds
    if (!Array.isArray(userIds) || !userIds.length || userIds.some(id => !members.some(member => member.id === id || mockDueDateId(member.id) === id))) {
      return respond({ message: 'Chỉ được gán thành viên thuộc Board.' }, 400)
    }
    assignees = [...assignees, ...members.filter(member => (userIds.includes(member.id) || userIds.includes(mockDueDateId(member.id)))
      && !assignees.some(item => mockDueDateId(item.id) === mockDueDateId(member.id)))]
  } else return respond({ message: 'Phương thức không hợp lệ.' }, 405)
  return respond({ data: { cardId: decodeURIComponent(cardMatch![1]),
    assignees: uuidRequest ? assignees.map(member => ({ ...member, id: mockDueDateId(member.id) })) : assignees } })
}
