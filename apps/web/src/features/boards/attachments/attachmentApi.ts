import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { attachmentDtoSchema, attachmentListSchema, attachmentSnapshotSchema, coverColorSchema, validateAttachment, type AttachmentAdapter } from './attachment'
import { attachmentAuthOptions, subscribeAttachmentSession } from './attachmentSession'
import { mockAttachmentAdapter } from './attachmentFixture'

const path = (id: string) => `/api/cards/${encodeURIComponent(z.uuid().parse(id))}/attachments`
const coverPath = (id: string) => `/api/cards/${encodeURIComponent(z.uuid().parse(id))}/cover`
const itemPath = (id: string, fileId: string) => `${path(id)}/${encodeURIComponent(z.uuid().parse(fileId))}`
export class UploadOutcomeUnknownError extends Error {
  constructor() { super('Chưa xác định máy chủ đã lưu file hay chưa. Hãy làm mới danh sách trước khi chọn tải lên lại.'); this.name = 'UploadOutcomeUnknownError' }
}
/** XHR is only a transport. apiRequest supplies Bearer/cookies/X-Client-Id,
 * checks the session and replays once only after an explicit 401 response. */
export function multipartTransport(progress: (percent: number) => void) {
  return (url: string, init: RequestInit): Promise<Response> => new Promise((resolve, reject) => {
    if (init.signal?.aborted) { reject(new DOMException('Upload cancelled', 'AbortError')); return }
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    const cleanup = () => init.signal?.removeEventListener('abort', abort)
    init.signal?.addEventListener('abort', abort, { once: true })
    xhr.open('POST', url)
    xhr.withCredentials = true
    xhr.timeout = 120_000
    new Headers(init.headers).forEach((value, name) => xhr.setRequestHeader(name, value))
    // No Content-Type: the browser creates the FormData multipart boundary.
    xhr.upload.onprogress = event => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)) }
    xhr.onload = () => {
      cleanup()
      if (xhr.status === 0) { reject(new UploadOutcomeUnknownError()); return }
      resolve(new Response(xhr.responseText, { status: xhr.status, headers: { 'Content-Type': 'application/json' } }))
    }
    xhr.onerror = xhr.ontimeout = () => { cleanup(); reject(new UploadOutcomeUnknownError()) }
    xhr.onabort = () => { cleanup(); reject(new DOMException('Upload cancelled', 'AbortError')) }
    xhr.send(init.body as FormData)
  })
}
async function request<T>(url: string, init: RequestInit, schema: z.ZodType<T>, transport?: ReturnType<typeof multipartTransport>): Promise<T> {
  const options = attachmentAuthOptions()
  const controller = new AbortController()
  const abort = () => controller.abort()
  const unsubscribe = subscribeAttachmentSession(abort)
  init.signal?.addEventListener('abort', abort, { once: true })
  if (init.signal?.aborted) controller.abort()
  try {
    const raw = await apiRequest<unknown>(url, { ...init, signal: controller.signal }, { ...options, transport })
    if (controller.signal.aborted || !options.isSessionCurrent()) throw new DOMException('Request cancelled', 'AbortError')
    const result = z.object({ data: schema }).safeParse(raw)
    if (!result.success) throw new ApiError('Phản hồi đính kèm không hợp lệ.', 502, 'INVALID_RESPONSE')
    return result.data.data
  } finally { unsubscribe(); init.signal?.removeEventListener('abort', abort) }
}
export const realAttachmentAdapter: AttachmentAdapter = {
  async list(cardId, signal) {
    const result = await request(path(cardId), { signal }, attachmentListSchema)
    const snapshot = attachmentSnapshotSchema.safeParse({ cardId, ...result })
    if (!snapshot.success) throw new ApiError('Phản hồi đính kèm không thuộc thẻ hiện tại.', 502, 'INVALID_RESPONSE')
    return snapshot.data
  },
  async upload(cardId, file, signal, progress, asCover = false) {
    const error = validateAttachment(file)
    if (error) throw new Error(error)
    const body = new FormData()
    body.append('file', file)
    return request(asCover ? coverPath(cardId) : path(cardId), { method: 'POST', body, signal },
      attachmentDtoSchema.refine(item => item.cardId === cardId && item.filename === file.name
        && item.sizeBytes === file.size && item.mimeType === file.type && item.isCover === asCover), multipartTransport(progress))
  },
  async delete(cardId, fileId, signal) {
    await request(itemPath(cardId, fileId), { method: 'DELETE', signal }, z.null())
  },
  async setCover(cardId, fileId, signal) {
    const url = coverPath(cardId)
    if (fileId === null) { await request(url, { method: 'DELETE', signal }, z.null()); return null }
    const result = await request(url, { method: 'PUT', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attachmentId: z.uuid().parse(fileId) }),
    }, z.object({ coverAttachment: attachmentDtoSchema.refine(file => file.cardId === cardId && file.id === fileId && file.isCover && file.isImage) }))
    return result.coverAttachment
  },
  async setCoverColor(cardId, color, signal) {
    const url = coverPath(cardId)
    const result = await request(url, { method: 'PUT', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ color: coverColorSchema.parse(color) }),
    }, z.object({ coverColor: coverColorSchema.refine(value => value === color) }))
    return result.coverColor
  },
  url: (cardId, fileId, download, signal) => request(`${itemPath(cardId, fileId)}/url?download=${download}`, { signal },
    z.object({ url: z.url().refine(value => {
      try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password }
      catch { return false }
    }), expiresIn: z.literal(300) })),
}
export const attachmentApi = (): AttachmentAdapter => isMockMode() ? mockAttachmentAdapter : realAttachmentAdapter
