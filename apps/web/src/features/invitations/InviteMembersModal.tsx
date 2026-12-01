import { wsService } from '../../shared/services/websocket'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { apiSessionRevision, subscribeApiSession } from '../auth/apiSession'
import { Check, CheckCircle2, ChevronDown, CircleAlert, Copy, Link2, LoaderCircle, Mail, RefreshCw, Send, ShieldCheck, Trash2, X } from 'lucide-react'
import { ApiError } from '../../api'
import { Modal } from '../../shared/components/Modal'
import { formatRoleLabel } from '../../shared'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { canBoard, normalizeBoardRole } from '../board-permissions'
import { InviteMembersTrigger } from './InviteMembersTrigger'
import { invitationApi, invitationError, invitationSessionRevision, parseInviteEmails,
  type Invitation, type InvitationScope, type InviteRole, type ScopeMember } from './invitationApi'
import './invitations.css'

export function InviteMembersButton({ scope, name, role }: { scope: InvitationScope; name: string; role?: string }) {
  const userId = useAuthStore(state => state.user?.id)
  const session = useSyncExternalStore(subscribeApiSession, apiSessionRevision, apiSessionRevision)
  const context = JSON.stringify([scope.type, scope.id, userId, session, role])
  const [openedContext, setOpenedContext] = useState<string | null>(null)
  const open = openedContext === context
  if (openedContext !== null && openedContext !== context) setOpenedContext(null)
  const canInvite = scope.type === 'board' ? canBoard(normalizeBoardRole(role), 'member:add') : role === 'Owner' || role === 'Admin' || role === 'OWNER' || role === 'ADMIN'
  return <>
    <InviteMembersTrigger canInvite={canInvite} compact={scope.type === 'board'} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpenedContext(context)} />
    {open && <InviteMembersModal key={context} scope={scope} name={name} onClose={() => setOpenedContext(null)} />}
  </>
}

export function InviteMembersModal({ scope, name, onClose }: { scope: InvitationScope; name: string; onClose: () => void }) {
  const user = useAuthStore(state => state.user)
  const [members, setMembers] = useState<ScopeMember[]>([])
  const [guests, setGuests] = useState<Awaited<ReturnType<typeof invitationApi.workspaceMembers>>['guests']>([])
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
  const confirmationRef = useRef<HTMLElement>(null)
  const confirmationCancelRef = useRef<HTMLButtonElement>(null)
  const confirmationOrigin = useRef<HTMLButtonElement | null>(null)
  const currentRole = members.find(member => member.id === user?.id)?.role
  const boardAdmin = scope.type === 'board' && canBoard(normalizeBoardRole(currentRole), 'member:add')
  const canInvite = !denied && (boardAdmin || scope.type === 'workspace' && (currentRole === 'OWNER' || currentRole === 'ADMIN'))
  const canManageMembers = !denied && (boardAdmin || scope.type === 'workspace' && currentRole === 'OWNER')

  useEffect(() => {
    if (!confirmation) return
    confirmationRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' })
    confirmationCancelRef.current?.focus({ preventScroll: true })
  }, [confirmation])

  const scopeType = scope.type
  const scopeId = scope.id
  const load = useCallback(async () => {
    const version = ++loadVersion.current
    const target = { type: scopeType, id: scopeId }
    const memberData = scopeType === 'workspace' ? await invitationApi.workspaceMembers(scopeId) : null
    const rows = memberData?.members ?? await invitationApi.members(target)
    const mine = rows.find(member => member.id === useAuthStore.getState().user?.id)?.role
    const allowed = scopeType === 'board' ? canBoard(normalizeBoardRole(mine), 'member:add') : mine === 'OWNER' || mine === 'ADMIN'
    if (!mounted.current || version !== loadVersion.current) return
    setMembers(rows)
    setGuests(memberData?.guests ?? [])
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

  useEffect(() => {
    const refresh = () => {
      void load().catch(err => {
        if (!mounted.current) return
        setError(invitationError(err))
        if (err instanceof ApiError && [403, 404].includes(err.status)) {
          setDenied(true)
          setMembers([])
          setGuests([])
          setPending([])
          setUrl('')
        }
      })
    }
    const unsubscribe = wsService.on('catalog:changed', refresh)
    const reconnect = wsService.on('connection:reconnected', refresh)
    return () => { unsubscribe(); reconnect() }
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
    <span className="invitation-role-field">
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)} disabled={busy || loading}>
        {options.map(option => <option key={option} value={option}>{formatRoleLabel(option)}</option>)}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  const confirm = () => void run(async () => {
    if (!confirmation) return
    if (confirmation.kind === 'invite') await invitationApi.revoke(scope, confirmation.id)
    else await invitationApi.removeMember(scope, confirmation.id)
    if (!mounted.current) return
    if (confirmation.id === createdLinkId.current) setUrl('')
    setConfirmation(null); setNotice('Đã cập nhật danh sách.'); await refresh()
  })
  const createdLinkId = useRef('')

  return <Modal title={`Thành viên: ${name}`} onClose={onClose} initialFocusRef={emailRef} className="invitation-modal" hideHeader>
    <header className="invitation-header">
      <div className="invitation-heading"><h2>Thành viên: {name}{scope.type === 'workspace' && !loading ? ` · ${members.length} thành viên${guests.length ? ` · ${guests.length} khách` : ''}` : ''}</h2></div>
      <div className="invitation-header-actions">
        <button type="button" className="invitation-icon-button" aria-label="Tải lại" title="Tải lại" disabled={busy || loading}
          onClick={() => void run(async () => { await load(); setDenied(false) })}><RefreshCw aria-hidden="true" /></button>
        <button type="button" className="invitation-icon-button" aria-label="Đóng cửa sổ" title="Đóng cửa sổ" onClick={onClose}><X aria-hidden="true" /></button>
      </div>
    </header>
    <div className="invitation-content">
      {loading && <p role="status" className="invitation-feedback invitation-feedback--loading"><LoaderCircle aria-hidden="true" />Đang tải thành viên…</p>}
      {busy && <p role="status" className="invitation-feedback invitation-feedback--loading"><LoaderCircle aria-hidden="true" />Đang xử lý…</p>}
      {error && <p role="alert" className="invitation-feedback invitation-feedback--error"><CircleAlert aria-hidden="true" />{error}</p>}
      {notice && <p role="status" className="invitation-feedback invitation-feedback--success"><CheckCircle2 aria-hidden="true" />{notice}</p>}
      {canInvite && <section aria-label="Mời thành viên">
        <h3>Mời thành viên</h3>
        <form onSubmit={event => { event.preventDefault(); void run(async () => {
          let parsed: string[]
          try { parsed = parseInviteEmails(emails) } catch (err) { emailRef.current?.focus(); throw err }
          await invitationApi.email(scope, parsed, role)
          if (!mounted.current) return
          setEmails(''); setNotice('Đã tiếp nhận lời mời và đưa email vào hàng đợi gửi.'); await refresh()
        }) }}>
          <label className="invitation-field-label" htmlFor="invitation-emails">Email (tối đa 50)</label>
          <textarea id="invitation-emails" ref={emailRef} value={emails} onChange={event => setEmails(event.target.value)} disabled={busy} rows={3} placeholder="ten@congty.com, ban@congty.com" />
          <div className="invitation-compose-actions">
            <div className="invitation-role-choice"><span className="invitation-field-label invitation-role-label">Vai trò</span>{roleSelect(role, 'Vai trò lời mời', next => setRole(next as InviteRole))}</div>
            <button type="submit" className="invitation-button invitation-button--primary" disabled={busy || loading}><Send aria-hidden="true" />Gửi lời mời</button>
          </div>
        <div className="invitation-link-option">
          <div className="invitation-link-description"><Link2 aria-hidden="true" /><div><p>Mời bằng liên kết</p><span>Chia sẻ liên kết với người bạn muốn mời.</span></div></div>
          <button type="button" className="invitation-button invitation-button--secondary" disabled={busy || loading} onClick={() => void run(async () => {
              const link = await invitationApi.link(scope, role)
              if (!mounted.current) return
              createdLinkId.current = link.id; setUrl(link.inviteUrl)
              setNotice('Đã tạo link. Hãy sao chép trước khi đóng cửa sổ.'); await refresh()
            })}>Tạo link mời</button>
        </div>
        </form>
        {url && <div className="invitation-url-field">
          <label className="invitation-field-label" htmlFor="invitation-url">Link mời</label>
          <div className="invitation-copy-row">
            <input id="invitation-url" readOnly value={url} onFocus={event => event.currentTarget.select()} />
            <button type="button" className="invitation-button invitation-button--secondary" disabled={busy} onClick={() => void run(async () => {
            try { await navigator.clipboard.writeText(url); if (mounted.current) setNotice('Đã sao chép link mời.') }
            catch { if (mounted.current) setError('Không thể sao chép tự động. Hãy chọn và sao chép link trong ô trên.') }
            })}><Copy aria-hidden="true" />Copy link</button>
          </div>
        </div>}
      </section>}
      <section aria-label="Danh sách thành viên"><h3>Thành viên {!loading && !error && <span className="invitation-count">({members.length})</span>}</h3>
        {!loading && !error && !members.length && <p className="invitation-empty">Chưa tải được thành viên.</p>}
        <ul className="invitation-list">{members.map(member => <li key={member.id} className="invitation-list-row">
          <div className="invitation-person">
            <span className="invitation-avatar" aria-hidden="true">{(member.fullName.trim() || member.email).charAt(0).toUpperCase()}</span>
            <div className="invitation-identity"><strong>{member.fullName}</strong><p>{member.email}</p></div>
          </div>
          {canManageMembers && member.id !== user?.id && !(scope.type === 'workspace' && member.role === 'OWNER')
            ? <div className="invitation-row-actions">
              {roleSelect(drafts[member.id] ?? member.role, `Vai trò của ${member.email}`, next => setDrafts({ ...drafts, [member.id]: next }), scope.type === 'board' ? ['Admin', 'Member', 'Observer'] : ['OWNER', 'ADMIN', 'MEMBER'])}
              <button type="button" className="invitation-icon-button invitation-icon-button--save invitation-icon-button--text-label" title="Lưu vai trò" aria-label="Lưu vai trò" disabled={busy || !drafts[member.id] || drafts[member.id] === member.role} onClick={() => void run(async () => {
                await invitationApi.memberRole(scope, member.id, drafts[member.id]); if (!mounted.current) return
                setDrafts({}); setNotice('Đã đổi vai trò thành viên.'); await refresh()
              })}><Check aria-hidden="true" />Lưu vai trò</button>
              <button type="button" className="invitation-icon-button invitation-icon-button--danger invitation-icon-button--text-label" title={`Xóa khỏi ${scope.type === 'board' ? 'Board' : 'Workspace'}`} aria-label={`Xóa khỏi ${scope.type === 'board' ? 'Board' : 'Workspace'}`} disabled={busy} onClick={event => { confirmationOrigin.current = event.currentTarget; setConfirmation({ kind: 'member', id: member.id, name: member.email }) }}>
                <Trash2 aria-hidden="true" />Xóa khỏi {scope.type === 'board' ? 'Board' : 'Workspace'}
              </button>
            </div> : <span className="invitation-role-badge"><ShieldCheck aria-hidden="true" />{formatRoleLabel(member.role)}{member.id === user?.id && <span className="invitation-self">Bạn</span>}</span>}
        </li>)}</ul>
      </section>
      {scope.type === 'workspace' && canInvite && guests.length > 0 && <section aria-label="Khách"><h3>Khách <span className="invitation-count">({guests.length})</span></h3>
        <ul className="invitation-list">{guests.map(guest => <li key={guest.id} className="invitation-list-row">
          <div className="invitation-person"><span className="invitation-avatar" aria-hidden="true">{guest.fullName.charAt(0).toUpperCase()}</span>
            <div className="invitation-identity"><strong>{guest.fullName}</strong><p>{guest.boards.map(board => `${board.name} (${formatRoleLabel(board.role)})`).join(' · ')}</p></div>
          </div>
        </li>)}</ul>
      </section>}
      {canInvite && <section aria-label="Lời mời đang chờ"><h3>Lời mời đang chờ {!loading && !error && <span className="invitation-count">({pending.length})</span>}</h3>
        {!loading && !error && !pending.length && <p className="invitation-empty">Không có lời mời đang chờ.</p>}
        <ul className="invitation-list">{pending.map(invite => <li key={invite.id} className="invitation-list-row">
          <div className="invitation-person">
            <span className="invitation-pending-icon" aria-hidden="true">{invite.kind === 'link' ? <Link2 /> : <Mail />}</span>
            <div className="invitation-identity"><strong>{invite.email ?? 'Link chia sẻ'}</strong><p>Hết hạn: {new Date(invite.expiresAt).toLocaleString('vi-VN')}</p></div>
          </div>
          <div className="invitation-row-actions">
            {roleSelect(drafts[invite.id] ?? invite.role, `Vai trò lời mời ${invite.email ?? invite.id}`, next => setDrafts({ ...drafts, [invite.id]: next }))}
            <button type="button" className="invitation-icon-button invitation-icon-button--save invitation-icon-button--text-label" title="Lưu" aria-label="Lưu" disabled={busy || !drafts[invite.id] || drafts[invite.id] === invite.role} onClick={() => void run(async () => {
              await invitationApi.changeRole(scope, invite.id, drafts[invite.id] as InviteRole)
              if (!mounted.current) return
              setDrafts({}); setNotice('Đã đổi vai trò lời mời.'); await refresh()
            })}><Check aria-hidden="true" />Lưu</button>
            <button type="button" className="invitation-icon-button invitation-icon-button--danger invitation-icon-button--text-label" title="Thu hồi lời mời" aria-label="Thu hồi lời mời" disabled={busy} onClick={event => { confirmationOrigin.current = event.currentTarget; setConfirmation({ kind: 'invite', id: invite.id, name: invite.email ?? 'Link chia sẻ' }) }}>
              <Trash2 aria-hidden="true" />Thu hồi lời mời
            </button>
          </div>
        </li>)}</ul>
      </section>}
      {confirmation && <section ref={confirmationRef} role="group" aria-label="Xác nhận thao tác" className="invitation-confirmation">
        <p>{confirmation.kind === 'invite' ? 'Thu hồi lời mời' : 'Xóa thành viên'} {confirmation.name}?</p>
        <div className="invitation-row-actions">
          <button type="button" className="invitation-button invitation-button--danger" disabled={busy} onClick={confirm}>Xác nhận</button>
          <button ref={confirmationCancelRef} type="button" className="invitation-button" disabled={busy} onClick={() => { setConfirmation(null); confirmationOrigin.current?.focus() }}>Hủy</button>
        </div>
      </section>}
    </div>
  </Modal>
}
