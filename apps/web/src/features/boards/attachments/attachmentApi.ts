import { z } from 'zod'
import { apiRequest, ApiError } from '../../../api'
import { isMockMode } from '../../../dataMode'
import { attachmentSnapshotSchema, validateAttachment, type AttachmentAdapter } from './attachment'
import { attachmentAuthOptions, attachmentSessionRevision } from './attachmentSession'
import { mockAttachmentAdapter } from './attachmentFixture'

const path = (cardId: string) => `/api/cards/${encodeURIComponent(cardId)}/attachments`
async function request<T>(url: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
  const options = attachmentAuthOptions()
  const raw = await apiRequest<unknown>(url, init, options)
  if (init.signal?.aborted || !options.isSessionCurrent()) throw new DOMException('Request cancelled', 'AbortError')
  const result = z.object({ data: schema }).safeParse(raw)
  if (!result.success) throw new ApiError('Phản hồi đính kèm không hợp lệ.', 502, 'INVALID_RESPONSE')
  return result.data.data
}
const snapshot = (cardId: string) => attachmentSnapshotSchema.refine(value => value.cardId === cardId)
  .refine(value => [value.cover, ...value.attachments.map(file => file.thumbnail)]
    .every(image => !image?.expiresAt || Date.parse(image.expiresAt) > Date.now()), 'Signed image URL has expired')
const httpUrl = z.url().refine(value => /^https?:\/\//i.test(value))
const uploadKeys = new WeakMap<File, Map<string, string>>()
export function uploadSignedFile(url: string, file: File, signal: AbortSignal, progress: (value: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Upload cancelled', 'AbortError')); return }
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    const cleanup = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    xhr.open('PUT', url)
    // Signed storage requests deliberately carry no application cookies/token.
    xhr.setRequestHeader('Content-Type', file.type)
    xhr.upload.onprogress = event => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)) }
    xhr.onload = () => { cleanup(); if (xhr.status >= 200 && xhr.status < 300) resolve(); else reject(new ApiError('Tải file thất bại. Vui lòng thử lại.', xhr.status)) }
    xhr.onerror = () => { cleanup(); reject(new Error('Mất kết nối khi tải file. Vui lòng thử lại.')) }
    xhr.onabort = () => { cleanup(); reject(new DOMException('Upload cancelled', 'AbortError')) }
    xhr.send(file)
  })
}
/** Proposed PBI-046 contract, not an existing backend integration. */
export const realAttachmentAdapter: AttachmentAdapter = {
  list: (id, signal) => request(path(id), { signal }, snapshot(id)),
  async upload(id, file, signal, progress) {
    const error = validateAttachment(file)
    if (error) throw new Error(error)
    const session = attachmentSessionRevision()
    let keys = uploadKeys.get(file)
    if (!keys) { keys = new Map(); uploadKeys.set(file, keys) }
    const scope = `${session}:${id}`
    if (!keys.has(scope)) keys.set(scope, crypto.randomUUID())
    const ticket = await request(`${path(id)}/uploads`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': keys.get(scope)! },
      body: JSON.stringify({ name: file.name, size: file.size, mimeType: file.type }),
    }, z.object({ uploadId: z.string().min(1), uploadUrl: httpUrl, expiresAt: z.iso.datetime({ offset: true }) }))
    if (Date.parse(ticket.expiresAt) <= Date.now()) throw new Error('URL tải lên đã hết hạn. Vui lòng thử lại.')
    await uploadSignedFile(ticket.uploadUrl, file, signal, progress)
    if (session !== attachmentSessionRevision() || signal.aborted) throw new DOMException('Session changed', 'AbortError')
    return request(`${path(id)}/uploads/${encodeURIComponent(ticket.uploadId)}/complete`, { method: 'POST', signal }, snapshot(id))
  },
  async delete(id, fileId, signal) {
    const result = await request(`${path(id)}/${encodeURIComponent(fileId)}`, { method: 'DELETE', signal }, snapshot(id))
    if (result.attachments.some(file => file.id === fileId) || result.cover?.attachmentId === fileId) throw new ApiError('Máy chủ chưa xác nhận xóa file.', 502, 'INVALID_RESPONSE')
    return result
  },
  setCover: (id, fileId, signal) => request(`/api/cards/${encodeURIComponent(id)}/cover`, {
    method: fileId === null ? 'DELETE' : 'PUT', signal,
    ...(fileId === null ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attachmentId: fileId }) }),
  }, snapshot(id).refine(result => (result.cover?.attachmentId ?? null) === fileId)),
  async download(id, fileId, signal) {
    const result = await request(`${path(id)}/${encodeURIComponent(fileId)}/download`, { signal }, z.object({ url: httpUrl, expiresAt: z.iso.datetime({ offset: true }) }))
    if (Date.parse(result.expiresAt) <= Date.now()) throw new Error('URL tải xuống đã hết hạn. Vui lòng thử lại.')
    return result.url
  },
}
export const attachmentApi = (): AttachmentAdapter => isMockMode() ? mockAttachmentAdapter : realAttachmentAdapter
