import { z } from 'zod'
import { apiRequest, ApiError } from '../../api'
import { useAuthStore } from '../auth/stores/useAuthStore'

export type InvitationScope = { type: 'board' | 'workspace'; id: string }
export type InviteRole = 'Member' | 'Observer' | 'MEMBER'
const roleSchema = z.enum(['Member', 'Observer', 'MEMBER'])
const invitationSchema = z.object({
  id: z.string().uuid(), kind: z.enum(['email', 'link']), boardId: z.string().nullable(),
  workspaceId: z.string().nullable(), email: z.string().nullable(), role: roleSchema,
  status: z.enum(['pending', 'accepted', 'revoked']), expiresAt: z.string().datetime(), createdAt: z.string().datetime(),
})
export type Invitation = z.infer<typeof invitationSchema>
const previewSchema = z.object({ scopeType: z.enum(['board', 'workspace']), name: z.string(),
  role: roleSchema, expiresAt: z.string().datetime(), requiresAuth: z.literal(true), alreadyAccepted: z.boolean().optional() })
export type InvitationPreview = z.infer<typeof previewSchema>
const acceptedSchema = z.object({ scopeType: z.enum(['board', 'workspace']), scopeId: z.string().uuid(),
  name: z.string(), role: z.enum(['Admin', 'Member', 'Observer', 'OWNER', 'ADMIN', 'MEMBER']) })
export type AcceptedInvitation = z.infer<typeof acceptedSchema>
export type ScopeMember = { id: string; fullName: string; email: string; role: string }
export type WorkspaceGuest = { id: string; fullName: string; boards: { id: string; name: string; role: string }[] }

let revision = 0
let refreshing = false
useAuthStore.subscribe((state, previous) => {
  if (state.user !== previous.user || state.isAuthenticated !== previous.isAuthenticated
    || (!refreshing && state.token !== previous.token)) revision++
})
export const invitationSessionRevision = () => revision

async function request<T>(path: string, init: RequestInit, schema: z.ZodType<T>, publicRead = false): Promise<T> {
  const session = useAuthStore.getState()
  const started = revision
  const isSessionCurrent = () => started === revision
  const response = await apiRequest<unknown>(path, { ...init, cache: 'no-store', referrerPolicy: 'no-referrer' },
    publicRead ? { refreshOnUnauthorized: false } : {
      accessToken: session.token, isSessionCurrent, refreshScope: `invitations:${started}`,
      onAccessToken: token => {
        refreshing = true
        try { useAuthStore.setState({ token }) } finally { refreshing = false }
      },
      onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
    })
  if (!publicRead && !isSessionCurrent()) throw new ApiError('Phiên đăng nhập đã thay đổi.', 409, 'SESSION_CHANGED')
  const parsed = z.object({ data: schema }).safeParse(response)
  if (!parsed.success) throw new ApiError('Phản hồi lời mời từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  return parsed.data.data
}
const base = (scope: InvitationScope) => `/api/${scope.type === 'board' ? 'boards' : 'workspaces'}/${encodeURIComponent(scope.id)}`
const json = (method: string, body: object): RequestInit => ({ method,
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const validRole = (scope: InvitationScope, role: InviteRole) => {
  if (scope.type === 'board' ? role === 'MEMBER' : role !== 'MEMBER') {
    throw new ApiError('Vai trò không hợp lệ cho phạm vi lời mời.', 400, 'INVALID_REQUEST')
  }
}
export function parseInviteEmails(value: string): string[] {
  const emails = value.split(/[,;\s]+/).filter(Boolean)
  const parsed = z.array(z.string().trim().toLowerCase().max(254).pipe(z.email())).min(1).max(50).safeParse(emails)
  if (!parsed.success) throw new ApiError('Nhập từ 1 đến 50 email hợp lệ, cách nhau bằng dấu phẩy, dấu chấm phẩy hoặc xuống dòng.', 400)
  return [...new Set(parsed.data)]
}
export const invitationApi = {
  list: (scope: InvitationScope) => request(`${base(scope)}/invitations`, {}, z.array(invitationSchema)),
  email(scope: InvitationScope, emails: string[], role: InviteRole) {
    validRole(scope, role)
    return request(`${base(scope)}/invitations/email`, json('POST', { emails, role }), z.array(invitationSchema))
  },
  link(scope: InvitationScope, role: InviteRole) {
    validRole(scope, role)
    return request(`${base(scope)}/invitations/links`, json('POST', { role }), invitationSchema.extend({ inviteUrl: z.string().url() }))
  },
  changeRole(scope: InvitationScope, id: string, role: InviteRole) {
    validRole(scope, role)
    return request(`${base(scope)}/invitations/${encodeURIComponent(id)}`, json('PATCH', { role }), invitationSchema)
  },
  revoke: (scope: InvitationScope, id: string) => request(`${base(scope)}/invitations/${encodeURIComponent(id)}`, { method: 'DELETE' }, invitationSchema),
  preview: (token: string) => request(`/api/invitations/${encodeURIComponent(token)}`, {}, previewSchema, true),
  accept: (token: string) => request(`/api/invitations/${encodeURIComponent(token)}/accept`, { method: 'POST' }, acceptedSchema),
  async members(scope: InvitationScope): Promise<ScopeMember[]> {
    if (scope.type === 'board') return request(`${base(scope)}/assignable-members`, {}, z.array(z.object({
      id: z.string().uuid(), fullName: z.string(), email: z.string(), role: z.enum(['Admin', 'Member', 'Observer']),
    })))
    const rows = await request(`${base(scope)}/members`, {}, z.array(z.object({ userId: z.string().uuid(),
      role: z.enum(['OWNER', 'ADMIN', 'MEMBER']), user: z.object({ fullName: z.string(), email: z.string() }) })))
    return rows.map(row => ({ id: row.userId, role: row.role, ...row.user }))
  },
  async workspaceMembers(id: string): Promise<{ members: ScopeMember[]; guests: WorkspaceGuest[] }> {
    const session = useAuthStore.getState()
    const response = await apiRequest<unknown>(`/api/workspaces/${encodeURIComponent(id)}/members`, {
      cache: 'no-store', referrerPolicy: 'no-referrer',
    }, { accessToken: session.token,
      onAccessToken: token => useAuthStore.setState({ token }),
      onUnauthorized: () => useAuthStore.setState({ user: null, token: null, isAuthenticated: false }),
    })
    const schema = z.object({ data: z.object({
      members: z.array(z.object({ userId: z.string().uuid(), role: z.enum(['OWNER', 'ADMIN', 'MEMBER']), user: z.object({ fullName: z.string(), email: z.string() }) })),
      guests: z.array(z.object({ id: z.string().uuid(), fullName: z.string(), boards: z.array(z.object({ id: z.string().uuid(), name: z.string(), role: z.string() })) })),
    }) })
    const parsed = schema.safeParse(response)
    if (!parsed.success) throw new ApiError('Phản hồi thành viên từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
    return { members: parsed.data.data.members.map(row => ({ id: row.userId, role: row.role, ...row.user })), guests: parsed.data.data.guests }
  },
  memberRole: (scope: InvitationScope, id: string, role: string) => request(`${base(scope)}/members/${encodeURIComponent(id)}`, json('PATCH', { role }), z.unknown()),
  removeMember: (scope: InvitationScope, id: string) => request(`${base(scope)}/members/${encodeURIComponent(id)}`, { method: 'DELETE' }, z.unknown()),
  workspace: (id: string) => request(`/api/workspaces/${encodeURIComponent(id)}`, {}, z.object({
    id: z.string().uuid(), name: z.string(), slug: z.string(), description: z.string().nullable(),
    ownerId: z.string().uuid(), createdAt: z.string(), role: z.enum(['OWNER', 'ADMIN', 'MEMBER']),
  })),
  board: (id: string) => request(`/api/boards/${encodeURIComponent(id)}`, {}, z.object({ id: z.string().uuid(), name: z.string() })),
}

export function invitationError(error: unknown): string {
  if (error instanceof ApiError) {
    const details = error.details
    const email = details && typeof details === 'object' && 'email' in details && typeof details.email === 'string' ? details.email : ''
    return email ? `${error.message} (${email})` : error.message
  }
  return 'Không thể kết nối máy chủ. Vui lòng thử lại.'
}
