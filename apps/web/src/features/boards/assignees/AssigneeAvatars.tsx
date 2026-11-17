import { useState } from 'react'
import type { CardAssignee } from '../types/board.types'

export function MemberAvatar({ member }: { member: CardAssignee }) {
  const [failed, setFailed] = useState(false)
  const safeUrl = member.avatarUrl && /^https?:\/\//i.test(member.avatarUrl) ? member.avatarUrl : null
  return <span role="img" aria-label={member.fullName || member.email} title={member.fullName || member.email}
    className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-semibold"
    style={{ backgroundColor: 'var(--clr-avatar-bg)', color: 'var(--clr-avatar-text)', borderColor: 'var(--clr-avatar-border)' }}>
    {safeUrl && !failed ? <img src={safeUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      : member.initials || (member.fullName || member.email).slice(0, 2).toUpperCase()}
  </span>
}

export function AssigneeAvatars({ members = [], className = 'mt-3 flex flex-wrap gap-1' }: {
  members?: CardAssignee[]; className?: string
}) {
  if (!members.length) return null
  return <ul aria-label="Thành viên phụ trách" className={className}>
    {members.map(member => <li key={member.id}><MemberAvatar member={member} /></li>)}
  </ul>
}
