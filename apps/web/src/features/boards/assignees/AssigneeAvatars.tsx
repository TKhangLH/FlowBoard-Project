import { useState } from 'react'
import type { CardAssignee } from '../types/board.types'
import { getInitials } from '../comments/comment'

const SAFE_AVATAR_REGEX = /^(https?:\/\/|data:image\/(jpeg|png|webp|gif);base64,)/i

export function MemberAvatar({ member }: { member: CardAssignee }) {
  const [failed, setFailed] = useState(false)
  const safeUrl = member.avatarUrl && SAFE_AVATAR_REGEX.test(member.avatarUrl.trim()) ? member.avatarUrl.trim() : null
  return <span role="img" aria-label={member.fullName || member.email} title={member.fullName || member.email}
    className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-semibold"
    style={{ backgroundColor: 'var(--clr-avatar-bg)', color: 'var(--clr-avatar-text)', borderColor: 'var(--clr-avatar-border)' }}>
    {safeUrl && !failed ? <img src={safeUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      : getInitials(member.fullName || member.email)}
  </span>
}

export function AssigneeAvatars({ members = [], className = 'mt-3 flex flex-wrap gap-1', maxVisible }: {
  members?: CardAssignee[]; className?: string; maxVisible?: number
}) {
  if (!members.length) return null
  const visible = maxVisible ? members.slice(0, maxVisible) : members
  const remaining = maxVisible ? members.length - visible.length : 0
  return <ul aria-label="Thành viên phụ trách" className={className}>
    {visible.map(member => <li key={member.id}><MemberAvatar member={member} /></li>)}
    {remaining > 0 && <li aria-label={`${remaining} thành viên khác`} className="inline-flex h-8 w-8 items-center justify-center rounded-full border text-[10px] font-semibold"
      style={{ backgroundColor: 'var(--clr-avatar-bg)', color: 'var(--clr-avatar-text)', borderColor: 'var(--clr-avatar-border)' }}>+{remaining}</li>}
  </ul>
}
