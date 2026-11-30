import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { BoardCardItem } from '../types/board.types'
import type { Attachment } from './attachment'
import { coverColorSchema } from './attachment'
import { getAttachmentUrl, invalidateAttachmentUrls, type AttachmentUrl } from './attachmentUrls'
import { attachmentSessionRevision, subscribeAttachmentSession } from './attachmentSession'

type ImageProps = {
  cardId: string
  image: Attachment
  alt: string
  compact?: boolean
  variant?: 'kanban' | 'compact' | 'banner'
  boardId: string
  retryable?: boolean
}
export function AttachmentImage(props: ImageProps) {
  const session = useSyncExternalStore(subscribeAttachmentSession, attachmentSessionRevision)
  return <SignedImage key={`${props.cardId}:${props.image.id}:${session}`} {...props} />
}
function SignedImage({ cardId, image, alt, compact = false, variant, retryable = true }: ImageProps) {
  const resolvedVariant = variant ?? (compact ? 'compact' : 'kanban')
  const imageFrame = resolvedVariant === 'compact'
    ? 'h-12 w-20 shrink-0 rounded'
    : resolvedVariant === 'banner'
      ? 'h-40 w-full'
      : '-mx-2 -mt-2 mb-2 h-36 w-[calc(100%+1rem)] max-w-none rounded-t-lg'
  const [source, setSource] = useState<AttachmentUrl | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const automaticRetry = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    const session = attachmentSessionRevision()
    let timer: number | undefined
    const load = async () => {
      try {
        const value = await getAttachmentUrl(cardId, image.id, false, controller.signal)
        if (controller.signal.aborted || session !== attachmentSessionRevision()) return
        setSource(value); setFailed(false)
        timer = window.setTimeout(() => { setSource(null); void load() }, Math.max(1, value.expiresAt - Date.now()))
      } catch {
        if (!controller.signal.aborted && session === attachmentSessionRevision()) { setSource(null); setFailed(true) }
      }
    }
    void load()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [cardId, image.id, attempt])
  if (failed) return <span className={`block overflow-auto bg-[var(--clr-surface-badge)] p-2 text-xs text-[var(--clr-text-muted)] ${imageFrame}`}>
    <span role="img" aria-label={`${alt}: không tải được ảnh`}>Không tải được ảnh</span>{' '}
    {retryable && <button type="button" data-no-drag className="underline" onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
      onClick={event => { event.stopPropagation(); automaticRetry.current = false; setFailed(false); setSource(null); setAttempt(value => value + 1) }}>Thử tải ảnh lại</button>}
  </span>
  if (!source) return <span role="status" className={`block bg-[var(--clr-surface-badge)] ${imageFrame}`}>
    <span className="sr-only">Đang tải ảnh…</span>
  </span>
  return <img src={source.url} alt={alt} draggable={false} referrerPolicy="no-referrer"
    className={`object-cover ${imageFrame}`} loading={resolvedVariant === 'banner' ? 'eager' : 'lazy'} decoding="async"
    onError={() => {
      invalidateAttachmentUrls(cardId, image.id, false, source.url)
      setSource(null)
      if (!automaticRetry.current) { automaticRetry.current = true; setAttempt(value => value + 1) }
      else setFailed(true)
    }} />
}
export const CardCover = memo(function CardCover({ boardId, card, compact = false, variant }: {
  boardId: string
  card: BoardCardItem
  compact?: boolean
  variant?: 'kanban' | 'compact' | 'banner'
}) {
  if (!card.coverAttachment) {
    if (!coverColorSchema.safeParse(card.coverColor).success) return null
    const shape = variant === 'banner' ? 'h-24 w-full' : compact || variant === 'compact'
      ? 'h-9 w-20 shrink-0 rounded' : '-mx-2 -mt-2 mb-2 h-9 w-[calc(100%+1rem)] rounded-t-lg'
    return <span role="img" aria-label={`Bìa màu: ${card.title}`} className={`block ${shape}`} style={{ backgroundColor: card.coverColor ?? undefined }} />
  }
  return <AttachmentImage boardId={boardId} cardId={card.id} image={card.coverAttachment} alt={`Ảnh bìa: ${card.title}`} compact={compact} variant={variant} />
})
