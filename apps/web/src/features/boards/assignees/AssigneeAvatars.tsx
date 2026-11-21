import type { CardAssignee } from '../types/board.types'
import { UserAvatar } from '../components/UserAvatar'

export function MemberAvatar({ member }: { member: CardAssignee }) {
  const name = member.fullName || member.email
  return <UserAvatar name={name} title={name} ariaLabel={name} avatarUrl={member.avatarUrl} initials={member.initials} />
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
