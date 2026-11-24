import { useEffect, useState } from 'react'
import type { BoardCardItem } from '../types/board.types'
import type { CardCover as Cover } from './attachment'
import { useAttachmentStore } from './attachmentStore'
import { refreshBoardCovers } from './coverData'

type ImageProps = {
  boardId: string; cardId: string; image: Omit<Cover, 'attachmentId'>; alt: string; compact?: boolean; attachment?: boolean
}
export function AttachmentImage(props: ImageProps) {
  return <SignedImage key={`${props.image.url}:${props.image.expiresAt}`} {...props} />
}
function SignedImage({ boardId, cardId, image, alt, compact = false, attachment = true }: ImageProps) {
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    let current = true
    const refresh = () => {
      setUnavailable(true)
      const request = attachment
        ? useAttachmentStore.getState().load(boardId, cardId).then(success => { if (!success) throw new Error('Refresh failed') })
        : refreshBoardCovers(boardId)
      void request.catch(() => { if (current) setFailed(true) })
    }
    const remaining = image.expiresAt ? Date.parse(image.expiresAt) - Date.now() : Infinity
    if (remaining <= 0 || attempt > 0) refresh()
    const timer = Number.isFinite(remaining) && remaining > 0 ? window.setTimeout(refresh, Math.min(remaining, 2_147_483_647)) : undefined
    return () => { current = false; window.clearTimeout(timer) }
  }, [image.url, image.expiresAt, boardId, cardId, attachment, attempt])
  if (failed || unavailable) return <span role="img" aria-label={`${alt}: không tải được ảnh`} className="block rounded bg-[var(--clr-surface-badge)] p-2 text-xs text-[var(--clr-text-muted)]">Không tải được ảnh</span>
  return <img src={image.url} alt={alt} draggable={false} referrerPolicy="no-referrer" className={compact ? 'h-12 w-20 shrink-0 rounded object-cover' : 'mb-2 max-h-40 w-full rounded object-cover'}
    onError={() => { setFailed(true); if (attempt === 0) setAttempt(1) }} />
}
export function CardCover({ boardId, card, compact = false }: { boardId: string; card: BoardCardItem; compact?: boolean }) {
  if (!card.cover) return null
  return <AttachmentImage key={card.cover.attachmentId} boardId={boardId} cardId={card.id} image={card.cover} alt={`Ảnh bìa: ${card.title}`} compact={compact} attachment={false} />
}
