import { createRoot } from 'react-dom/client'
import { ApiError } from '../../api'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { invitationApi, type Invitation, type InvitationScope, type ScopeMember } from './invitationApi'
import { InviteMembersModal } from './InviteMembersModal'
import '../../index.css'

const previewRoot = document.querySelector('[data-modal-preview]')
if (previewRoot) {
  const mode = new URLSearchParams(location.search).get('state') ?? 'full'
  const userId = '11111111-1111-4111-8111-111111111111'
  const guestId = '22222222-2222-4222-8222-222222222222'
  const scope: InvitationScope = { type: 'workspace', id: '33333333-3333-4333-8333-333333333333' }
  useAuthStore.persist.setOptions({ storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } })
  useAuthStore.setState({ user: { id: userId, name: 'Người quản trị', email: 'admin@example.invalid' },
    token: 'synthetic-preview-only', isAuthenticated: true })
  let members: ScopeMember[] = [
    { id: userId, fullName: 'Người quản trị', email: 'admin@example.invalid', role: 'OWNER' },
    { id: guestId, fullName: 'Thành viên mẫu', email: 'member@example.invalid', role: 'MEMBER' },
  ]
  let sequence = 4
  const invitation = (email: string | null): Invitation => ({
    id: `${String(sequence++).padStart(8, '0')}-4444-4444-8444-444444444444`, kind: email ? 'email' : 'link',
    workspaceId: scope.id, boardId: null, email, role: 'MEMBER', status: 'pending',
    createdAt: '2026-11-19T01:00:00.000Z', expiresAt: '2026-11-20T01:00:00.000Z',
  })
  let pending = mode === 'empty' ? [] : [invitation('guest@example.invalid'), invitation(null)]
  invitationApi.members = async () => {
    if (mode === 'loading') return new Promise<ScopeMember[]>(() => {})
    if (mode === 'error') throw new ApiError('Chưa tải được thành viên. Hãy nhấn Tải lại để thử lại.', 503)
    return members.map(member => ({ ...member }))
  }
  invitationApi.list = async () => pending.map(invite => ({ ...invite }))
  invitationApi.email = async (_scope, emails, role) => {
    const result = emails.map(email => ({ ...invitation(email), role }))
    pending = [...pending, ...result]
    return result
  }
  invitationApi.link = async (_scope, role) => {
    const invite = { ...invitation(null), role }
    pending = [...pending, invite]
    return { ...invite, inviteUrl: `${location.origin}/invitations/accept?token=${'a'.repeat(43)}` }
  }
  invitationApi.memberRole = async (_scope, id, role) => { members = members.map(member => member.id === id ? { ...member, role } : member) }
  invitationApi.removeMember = async (_scope, id) => { members = members.filter(member => member.id !== id) }
  invitationApi.changeRole = async (_scope, id, role) => {
    pending = pending.map(invite => invite.id === id ? { ...invite, role } : invite)
    return pending.find(invite => invite.id === id)!
  }
  invitationApi.revoke = async (_scope, id) => {
    const invite = pending.find(invite => invite.id === id)!
    pending = pending.filter(invite => invite.id !== id)
    return { ...invite, status: 'revoked' }
  }
  createRoot(previewRoot).render(<InviteMembersModal scope={scope} name="Workspace minh họa" onClose={() => { location.hash = 'closed' }} />)
  if (mode === 'confirmation') {
    const observer = new MutationObserver(() => {
      const revoke = document.querySelector<HTMLButtonElement>('button[title="Thu hồi lời mời"]')
      if (!revoke) return
      observer.disconnect()
      revoke.click()
    })
    observer.observe(previewRoot, { childList: true, subtree: true })
  }
}
