import { useState } from 'react'
import { getInitials } from '../comments/comment'

const SAFE_AVATAR_REGEX = /^(https?:\/\/|data:image\/(jpeg|png|webp|gif);base64,)/i

export function UserAvatar({
  name,
  avatarUrl,
  initials,
  sizeClassName = 'h-8 w-8',
  className = '',
  title = name,
  ariaLabel = `Avatar ${name || 'người dùng'}`,
  'data-comment-avatar': commentId,
}: {
  name: string
  avatarUrl?: string | null
  initials?: string
  sizeClassName?: string
  className?: string
  title?: string
  ariaLabel?: string
  'data-comment-avatar'?: string
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const safeUrl = avatarUrl?.trim() && SAFE_AVATAR_REGEX.test(avatarUrl.trim()) ? avatarUrl.trim() : null
  const showImage = safeUrl !== null && failedUrl !== safeUrl

  return (
    <span
      role="img"
      aria-label={ariaLabel}
      title={title}
      data-comment-avatar={commentId}
      className={`inline-flex ${sizeClassName} shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-semibold ${className}`}
      style={{
        backgroundColor: 'var(--clr-avatar-bg)',
        color: 'var(--clr-avatar-text)',
        borderColor: 'var(--clr-avatar-border)',
      }}
    >
      {showImage ? (
        <img
          src={safeUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailedUrl(safeUrl)}
        />
      ) : (
        initials || getInitials(name)
      )}
    </span>
  )
}
