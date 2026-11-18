import type { ButtonHTMLAttributes } from 'react'
import { Check, CircleAlert, LoaderCircle, UserRoundPlus, UsersRound } from 'lucide-react'
import './member-actions.css'

type TriggerStatus = 'idle' | 'loading' | 'error' | 'success'

interface InviteMembersTriggerProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  canInvite: boolean
  compact?: boolean
  status?: TriggerStatus
}

export function InviteMembersTrigger({
  canInvite, compact = false, status = 'idle', className = '', disabled,
  type = 'button', 'aria-busy': ariaBusy, 'aria-invalid': ariaInvalid, ...props
}: InviteMembersTriggerProps) {
  const label = canInvite ? 'Mời thành viên' : 'Thành viên'
  const Icon = status === 'loading' ? LoaderCircle
    : status === 'error' ? CircleAlert
      : status === 'success' ? Check
        : canInvite ? UserRoundPlus : UsersRound

  return <button
    {...props}
    type={type}
    className={`invite-members-trigger${compact ? ' invite-members-trigger--compact' : ''} ${className}`.trim()}
    disabled={disabled || status === 'loading'}
    aria-label={label}
    aria-busy={status === 'loading' || ariaBusy || undefined}
    aria-invalid={status === 'error' || ariaInvalid || undefined}
    data-status={status}
  >
    <Icon className="invite-members-trigger__icon" aria-hidden="true" />
    <span className="invite-members-trigger__label">{label}</span>
  </button>
}
