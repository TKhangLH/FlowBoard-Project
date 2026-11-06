import { useEffect, useRef, useState } from 'react'
import type { AssignableMember, Board, BoardCardItem } from '../types/board.types'
import { assigneeApi } from './assigneeApi'
import { canAssignMembers, toggleAssignee } from './assigneeData'
import { AssigneeAvatars, MemberAvatar } from './AssigneeAvatars'

export function CardAssignees({ board, card }: { board: Board; card: BoardCardItem }) {
  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState<AssignableMember[]>([])
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)
  const active = useRef(false)
  const busy = useRef(false)
  const editable = canAssignMembers(board)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  useEffect(() => {
    if (!open || !editable) return
    let current = true
    assigneeApi.members(board.id).then(result => { if (current) setMembers(result) })
      .catch(() => { if (current) setError('Không thể tải thành viên Board. Vui lòng thử lại.') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [board.id, open, editable, attempt])
  const toggle = async (id: string, selected: boolean) => {
    if (busy.current || !editable) return
    busy.current = true; setPending(true); setError('')
    try { await toggleAssignee(board.id, card.id, id, selected) }
    catch (cause) { if (active.current) setError(cause instanceof Error ? cause.message : 'Không thể cập nhật thành viên.') }
    finally { busy.current = false; if (active.current) setPending(false) }
  }
  const search = query.trim().toLocaleLowerCase('vi')
  const resetLoading = () => { setLoading(true); setError(''); setMembers([]) }
  const filtered = members.filter(member => `${member.fullName} ${member.email}`.toLocaleLowerCase('vi').includes(search))
  return <section aria-label="Thành viên của thẻ" className="mt-5 space-y-3">
    <h3 className="font-semibold">Thành viên phụ trách</h3>
    <AssigneeAvatars members={card.assignees} />
    {!card.assignees?.length && <p className="text-sm" style={{ color: 'var(--clr-text-muted)' }}>Chưa có thành viên phụ trách.</p>}
    {editable && <button type="button" aria-expanded={open} className="rounded-lg border border-indigo-400/40 px-3 py-2 text-sm" onClick={() => { if (!open) resetLoading(); setOpen(value => !value) }}>Thành viên</button>}
    {open && editable && <div className="space-y-3">
      <label className="block text-sm">Tìm thành viên<input type="search" value={query} onChange={event => setQuery(event.target.value)}
        className="mt-1 w-full rounded-lg border p-2" style={{ backgroundColor: 'var(--clr-surface-input)', borderColor: 'var(--clr-border)' }} /></label>
      {loading && <p role="status">Đang tải thành viên…</p>}
      {!loading && <fieldset disabled={pending} aria-busy={pending} className="max-h-64 space-y-2 overflow-y-auto">
        <legend className="mb-2 text-sm">Chọn thành viên của Board</legend>
        {filtered.map(member => <label key={member.id} className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-indigo-500/10">
          <input type="checkbox" aria-label={member.fullName || member.email} checked={card.assignees?.some(item => item.id === member.id) ?? false}
            onChange={event => { void toggle(member.id, event.target.checked) }} />
          <MemberAvatar member={member} />
          <span className="min-w-0"><span className="block break-words">{member.fullName}</span><span className="block break-all text-xs" style={{ color: 'var(--clr-text-muted)' }}>{member.email}</span></span>
        </label>)}
        {!filtered.length && !error && <p className="text-sm">{members.length ? 'Không tìm thấy thành viên phù hợp.' : 'Board chưa có thành viên để gán.'}</p>}
      </fieldset>}
      {pending && <p role="status">Đang cập nhật thành viên…</p>}
      {error && <div><p role="alert">{error}</p>{!members.length && <button type="button" onClick={() => { resetLoading(); setAttempt(value => value + 1) }}>Thử lại</button>}</div>}
    </div>}
  </section>
}
