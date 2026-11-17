import { z } from 'zod'
import { apiRequest } from '../src/api'
import { isMockMode } from '../src/dataMode'
import { useAuthStore } from '../src/features/auth/stores/useAuthStore'
import { normalizeBoardRole } from '../src/features/board-permissions'
import { commentApi } from '../src/features/boards/comments/commentApi'
import type { Board } from '../src/features/boards/types/board.types'

export const fixtureSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  listId: z.string().uuid(),
  cardId: z.string().uuid(),
})
export type FixtureIds = z.infer<typeof fixtureSchema>

const metadataSchema = z.object({ data: z.array(z.object({
  id: z.string().uuid(), workspaceId: z.string().uuid(), name: z.string(), role: z.string(),
})) })

/** Operator confirmation is a prerequisite, not proof of database isolation.
 * No default IDs, login bypass, role override, response stubs or production-store writes.
 */
export async function loadRealFixture(raw: FixtureIds, confirmedSynthetic: boolean) {
  if (!confirmedSynthetic) throw new Error('Cần xác minh môi trường chỉ chứa dữ liệu tổng hợp trước.')
  if (isMockMode()) throw new Error('Harness này không chạy trong mock mode.')
  const ids = fixtureSchema.parse(raw)
  const session = useAuthStore.getState()
  if (!session.isAuthenticated || !session.user || !session.token) {
    throw new Error('Hãy đăng nhập phiên thử nghiệm ở trang chính cùng origin trước.')
  }
  const isCurrent = () => {
    const current = useAuthStore.getState()
    return current.user === session.user && current.isAuthenticated
  }
  // Bootstrap does not refresh/login automatically. Comments use their normal
  // production adapter (including refresh) once the fixture is validated.
  const response = await apiRequest<unknown>(
    `/api/workspaces/${encodeURIComponent(ids.workspaceId)}/boards`,
    { method: 'GET' },
    { accessToken: session.token, refreshOnUnauthorized: false, isSessionCurrent: isCurrent },
  )
  if (!isCurrent()) throw new Error('Phiên thử nghiệm đã thay đổi; hãy kết nối lại fixture.')
  const metadata = metadataSchema.parse(response).data.find(board => board.id === ids.boardId)
  if (!metadata || metadata.workspaceId !== ids.workspaceId) throw new Error('Không tìm thấy board fixture trong workspace.')
  const normalized = normalizeBoardRole(metadata.role)
  const role = normalized === 'ADMIN' ? 'Admin' : normalized === 'MEMBER' ? 'Member'
    : normalized === 'OBSERVER' ? 'Observer' : undefined
  if (!role) throw new Error('BE không trả role hợp lệ cho phiên thử nghiệm.')
  // The real GET proves this UUID exists and is readable by this actor. No
  // child-read endpoint exists to verify its board/list association; the operator
  // must provide that association from the owned fixture's provisioning record.
  await commentApi.getCardComments(ids.cardId)
  if (!isCurrent()) throw new Error('Phiên thử nghiệm đã thay đổi; hãy kết nối lại fixture.')
  const card = { id: ids.cardId, title: 'FE018 — thẻ kiểm thử tổng hợp' }
  const board: Board = { id: metadata.id, workspaceId: metadata.workspaceId,
    name: metadata.name, role, lists: [{ id: ids.listId, title: 'Fixture FE018', cards: [card] }] }
  return { ids, board, card, user: session.user }
}
