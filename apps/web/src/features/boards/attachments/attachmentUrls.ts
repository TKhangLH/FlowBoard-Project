import { ApiError } from '../../../api'
import { attachmentApi } from './attachmentApi'
import { attachmentSessionRevision, subscribeAttachmentSession } from './attachmentSession'

export interface AttachmentUrl { url: string; expiresAt: number }
interface Entry {
  cardId: string; attachmentId: string; download: boolean; controller: AbortController
  users: number; promise?: Promise<AttachmentUrl>; value?: AttachmentUrl
}
const cache = new Map<string, Entry>()
const cancelled = () => new DOMException('Attachment URL cancelled', 'AbortError')
subscribeAttachmentSession(() => { cache.forEach(entry => entry.controller.abort()); cache.clear() })
export function invalidateAttachmentUrls(cardId: string, attachmentId?: string, download?: boolean, previousUrl?: string) {
  for (const [key, entry] of cache) {
    if (entry.cardId !== cardId || (attachmentId !== undefined && entry.attachmentId !== attachmentId)
      || (download !== undefined && entry.download !== download)
      || (previousUrl !== undefined && entry.value?.url !== previousUrl)) continue
    cache.delete(key); entry.controller.abort()
  }
}
/** Memory only. Each caller owns its cancellation; one unmount must not abort
 * the request still needed by another image/view. No signed URL is persisted. */
export function getAttachmentUrl(cardId: string, attachmentId: string, download: boolean, signal: AbortSignal): Promise<AttachmentUrl> {
  if (signal.aborted) return Promise.reject(cancelled())
  const session = attachmentSessionRevision()
  const key = JSON.stringify([session, cardId, attachmentId, download])
  let entry = cache.get(key)
  if (entry?.value && entry.value.expiresAt > Date.now()) {
    const cached = entry
    return Promise.resolve().then(() => {
      if (signal.aborted || session !== attachmentSessionRevision() || cache.get(key) !== cached) throw cancelled()
      return cached.value!
    })
  }
  if (entry?.value) { cache.delete(key); entry.controller.abort(); entry = undefined }
  if (!entry) {
    entry = { cardId, attachmentId, download, controller: new AbortController(), users: 0 }
    const created = entry
    cache.set(key, created)
    created.promise = Promise.resolve().then(async () => {
      const started = Date.now()
      const result = await attachmentApi().url(cardId, attachmentId, download, created.controller.signal)
      if (created.controller.signal.aborted || session !== attachmentSessionRevision() || cache.get(key) !== created) throw cancelled()
      const expiresAt = started + result.expiresIn * 1000
      if (expiresAt <= Date.now()) throw new ApiError('URL đã hết hạn. Vui lòng thử lại.', 502)
      created.value = { url: result.url, expiresAt }
      return created.value
    }).catch(error => { if (cache.get(key) === created) cache.delete(key); throw error })
  }
  const selected = entry
  selected.users++
  return new Promise((resolve, reject) => {
    let finished = false
    const cleanup = () => {
      if (finished) return
      finished = true; signal.removeEventListener('abort', abort); selected.users--
      if (!selected.users && !selected.value) {
        if (cache.get(key) === selected) cache.delete(key)
        selected.controller.abort()
      }
    }
    const abort = () => { cleanup(); reject(cancelled()) }
    signal.addEventListener('abort', abort, { once: true })
    void selected.promise!.then(value => { if (!finished) { cleanup(); resolve(value) } }, error => { if (!finished) { cleanup(); reject(error) } })
  })
}
