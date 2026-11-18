import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api'
import { Modal } from '../../shared/components/Modal'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { canBoard, normalizeBoardRole } from '../board-permissions'
import { invitationApi, invitationError, invitationSessionRevision, parseInviteEmails,
  type Invitation, type InvitationScope, type InviteRole, type ScopeMember } from './invitationApi'
import './invitations.css'

export function InviteMembersButton({ scope, name, role }: { scope: InvitationScope; name: string; role?: string }) {
  const userId = useAuthStore(state => state.user?.id)
  const [open, setOpen] = useState(false)
  const canInvite = scope.type === 'board' ? canBoard(normalizeBoardRole(role), 'member:add') : role === 'Admin' || role === 'OWNER' || role === 'ADMIN'
  return <>
    <button type="button" className="board-tool-button" onClick={() => setOpen(true)}>{canInvite ? 'Mời thành viên' : 'Thành viên'}</button>
    {open && <InviteMembersModal key={`${scope.type}:${scope.id}:${userId}`} scope={scope} name={name} onClose={() => setOpen(false)} />}
  </>
}

export function InviteMembersModal({ scope, name, onClose }: { scope: InvitationScope; name: string; onClose: () => void }) {
  const user = useAuthStore(state => state.user)
  const [members, setMembers] = useState<ScopeMember[]>([])
  const [pending, setPending] = useState<Invitation[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [denied, setDenied] = useState(false)
  const [emails, setEmails] = useState('')
  const [role, setRole] = useState<InviteRole>(scope.type === 'board' ? 'Member' : 'MEMBER')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmation, setConfirmation] = useState<{ kind: 'invite' | 'member'; id: string; name: string } | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const mounted = useRef(true)
  const locked = useRef(false)
  const loadVersion = useRef(0)
  const emailRef = useRef<HTMLTextAreaElement>(null)
  const currentRole = members.find(member => member.id === user?.id)?.role
  const boardAdmin = scope.type === 'board' && canBoard(normalizeBoardRole(currentRole), 'member:add')
  const canInvite = !denied && (boardAdmin || scope.type === 'workspace' && (currentRole === 'OWNER' || currentRole === 'ADMIN'))
  const canManageMembers = !denied && (boardAdmin || scope.type === 'workspace' && currentRole === 'OWNER')

  const scopeType = scope.type
  const scopeId = scope.id
  const load = useCallback(async () => {
    const version = ++loadVersion.current
    const target = { type: scopeType, id: scopeId }
    const rows = await invitationApi.members(target)
    const mine = rows.find(member => member.id === useAuthStore.getState().user?.id)?.role
    const allowed = scopeType === 'board' ? canBoard(normalizeBoardRole(mine), 'member:add') : mine === 'OWNER' || mine === 'ADMIN'
    if (!mounted.current || version !== loadVersion.current) return
    setMembers(rows)
    if (allowed) {
      const invites = await invitationApi.list(target)
      if (mounted.current && version === loadVersion.current) setPending(invites)
    } else setPending([])
  }, [scopeType, scopeId])
  useEffect(() => {
    mounted.current = true
    void Promise.resolve().then(load).catch(err => { if (mounted.current) {
      setError(invitationError(err))
      if (err instanceof ApiError && err.status === 403) { setDenied(true); setPending([]); setUrl('') }
      if (err instanceof ApiError && err.status === 403) setDenied(true)
    } })
      .finally(() => { if (mounted.current) setLoading(false) })
    return () => { mounted.current = false }
  }, [load])

  const run = async (action: () => Promise<void>) => {
    if (locked.current) return
    locked.current = true
    setBusy(true); setError(''); setNotice('')
    const started = invitationSessionRevision()
    try { await action() }
    catch (err) {
      if (mounted.current && started === invitationSessionRevision()) {
        setError(invitationError(err))
        if (err instanceof ApiError && err.status === 403) { setDenied(true); setPending([]); setUrl('') }
      }
    } finally {
      locked.current = false
      if (mounted.current) setBusy(false)
    }
  }
  const refresh = async () => {
    try { await load() } catch { if (mounted.current) setError('Thao tác đã thành công nhưng chưa tải lại được danh sách. Hãy nhấn Tải lại.') }
  }
  const roles = scope.type === 'board' ? ['Member', 'Observer'] : ['MEMBER']
  const roleSelect = (value: string, label: string, onChange: (next: string) => void, options = roles) =>
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)} disabled={busy || loading}>
      {options.map(option => <option key={option}>{option}</option>)}
    </select>
  const confirm = () => void run(async () => {
    if (!confirmation) return
    if (confirmation.kind === 'invite') await invitationApi.revoke(scope, confirmation.id)
    else await invitationApi.removeMember(scope, confirmation.id)
    if (!mounted.current) return
    if (confirmation.id === createdLinkId.current) setUrl('')
    setConfirmation(null); setNotice('Đã cập nhật danh sách.'); await refresh()
  })
  const createdLinkId = useRef('')

  return <Modal title={`Thành viên — ${name}`} onClose={onClose} initialFocusRef={emailRef} className="invitation-modal">
    <div className="invitation-content">
      {loading && <p role="status">Đang tải thành viên…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy || loading} onClick={() => void run(async () => { await load(); setDenied(false) })}>Tải lại</button>
      {canInvite && <section aria-label="Mời thành viên">
        <h3>Mời thành viên</h3>
        <form onSubmit={event => { event.preventDefault(); void run(async () => {
          let parsed: string[]
          try { parsed = parseInviteEmails(emails) } catch (err) { emailRef.current?.focus(); throw err }
          await invitationApi.email(scope, parsed, role)
          if (!mounted.current) return
          setEmails(''); setNotice('Đã tiếp nhận lời mời và đưa email vào hàng đợi gửi.'); await refresh()
        }) }}>
          <label htmlFor="invitation-emails">Email (tối đa 50)</label>
          <textarea id="invitation-emails" ref={emailRef} value={emails} onChange={event => setEmails(event.target.value)} disabled={busy} rows={3} placeholder="one@example.invalid, two@example.invalid" />
          <div className="invitation-actions">{roleSelect(role, 'Vai trò lời mời', next => setRole(next as InviteRole))}
            <button type="submit" disabled={busy || loading}>Gửi lời mời</button>
            <button type="button" disabled={busy || loading} onClick={() => void run(async () => {
              const link = await invitationApi.link(scope, role)
              if (!mounted.current) return
              createdLinkId.current = link.id; setUrl(link.inviteUrl)
              setNotice('Đã tạo link. Hãy sao chép trước khi đóng cửa sổ.'); await refresh()
            })}>Tạo link mời</button>
          </div>
        </form>
        {url && <div>
          <label htmlFor="invitation-url">Link mời</label><input id="invitation-url" readOnly value={url} onFocus={event => event.currentTarget.select()} />
          <button type="button" disabled={busy} onClick={() => void run(async () => {
            try { await navigator.clipboard.writeText(url); if (mounted.current) setNotice('Đã sao chép link mời.') }
            catch { if (mounted.current) setError('Không thể sao chép tự động. Hãy chọn và sao chép link trong ô trên.') }
          })}>Copy link</button>
        </div>}
      </section>}
      <section aria-label="Danh sách thành viên"><h3>Thành viên ({members.length})</h3>
        {!loading && !members.length && <p>Chưa tải được thành viên.</p>}
        <ul>{members.map(member => <li key={member.id}>
          <div><strong>{member.fullName}</strong><p>{member.email}</p></div>
          {canManageMembers && member.id !== user?.id && !(scope.type === 'workspace' && member.role === 'OWNER')
            ? <div className="invitation-actions">
              {roleSelect(drafts[member.id] ?? member.role, `Vai trò của ${member.email}`, next => setDrafts({ ...drafts, [member.id]: next }), scope.type === 'board' ? ['Admin', 'Member', 'Observer'] : ['OWNER', 'ADMIN', 'MEMBER'])}
              <button disabled={busy || !drafts[member.id] || drafts[member.id] === member.role} onClick={() => void run(async () => {
                await invitationApi.memberRole(scope, member.id, drafts[member.id]); if (!mounted.current) return
                setDrafts({}); setNotice('Đã đổi vai trò thành viên.'); await refresh()
              })}>Lưu vai trò</button>
              <button disabled={busy} onClick={() => setConfirmation({ kind: 'member', id: member.id, name: member.email })}>Xóa khỏi {scope.type === 'board' ? 'Board' : 'Workspace'}</button>
            </div> : <span>{member.role}{member.id === user?.id ? ' (Bạn)' : ''}</span>}
        </li>)}</ul>
      </section>
      {canInvite && <section aria-label="Lời mời đang chờ"><h3>Lời mời đang chờ ({pending.length})</h3>
        {!pending.length && <p>Không có lời mời đang chờ.</p>}
        <ul>{pending.map(invite => <li key={invite.id}>
          <div><strong>{invite.email ?? 'Link chia sẻ'}</strong><p>Hết hạn: {new Date(invite.expiresAt).toLocaleString('vi-VN')}</p></div>
          <div className="invitation-actions">
            {roleSelect(drafts[invite.id] ?? invite.role, `Vai trò lời mời ${invite.email ?? invite.id}`, next => setDrafts({ ...drafts, [invite.id]: next }))}
            <button disabled={busy || !drafts[invite.id] || drafts[invite.id] === invite.role} onClick={() => void run(async () => {
              await invitationApi.changeRole(scope, invite.id, drafts[invite.id] as InviteRole)
              if (!mounted.current) return
              setDrafts({}); setNotice('Đã đổi vai trò lời mời.'); await refresh()
            })}>Lưu</button>
            <button disabled={busy} onClick={() => setConfirmation({ kind: 'invite', id: invite.id, name: invite.email ?? 'Link chia sẻ' })}>Thu hồi lời mời</button>
          </div>
        </li>)}</ul>
      </section>}
      {confirmation && <section role="group" aria-label="Xác nhận thao tác">
        <p>{confirmation.kind === 'invite' ? 'Thu hồi lời mời' : 'Xóa thành viên'} {confirmation.name}?</p>
        <button disabled={busy} onClick={confirm}>Xác nhận</button> <button disabled={busy} onClick={() => setConfirmation(null)}>Hủy</button>
      </section>}
    </div>
  </Modal>
}
