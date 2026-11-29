import type { Attachment } from './attachment'
import type { BoardList } from '../types/board.types'
import { subscribeAttachmentSession } from './attachmentSession'

let revision = 0
const confirmed = new Map<string, { revision: number; cover: Attachment | null; color?: string | null }>()
export const coverReadRevision = () => revision
export function confirmCover(cardId: string, cover: Attachment | null, color?: string | null) {
  confirmed.set(cardId, { revision: ++revision, cover, color })
}
/** A Board read started before a confirmed attachment write may update other
 * fields, but cannot roll that cover back, even when null === null. */
export function preserveNewerCovers(lists: BoardList[], started: number): BoardList[] {
  return lists.map(list => ({ ...list, cards: list.cards.map(card => {
    const latest = confirmed.get(card.id)
    return latest && latest.revision > started ? { ...card, coverAttachment: latest.cover,
      ...(latest.color !== undefined && (latest.color || card.coverColor) ? { coverColor: latest.color } : {}) } : card
  }) }))
}
subscribeAttachmentSession(() => { confirmed.clear(); revision++ })
