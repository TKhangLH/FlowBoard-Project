import { ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { canEditAttachments } from './attachmentPermissions'
import { useBoardStore } from '../stores/useBoardStore'
import { isAttachmentImage, validateAttachment, type AttachmentAdapter, type AttachmentSnapshot } from './attachment'

// Explicit mock-only fixture, isolated from the production adapter. IndexedDB
// persists synthetic bytes across reloads without localStorage's small quota.
type Fixture = { snapshot: AttachmentSnapshot; files: Record<string, string> }
function retireCover(fixture: Fixture) {
  const cover = fixture.snapshot.coverAttachment
  if (cover && !fixture.snapshot.attachments.some(item => item.id === cover.id)) delete fixture.files[cover.id]
}
const testFixtures = new Map<string, Fixture>()
const memoryTest = () => import.meta.env.MODE === 'test' && typeof indexedDB === 'undefined'
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('flowboard-pbi046-fixture-v2', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('cards')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
function fixtureKey(cardId: string) { return `${useAuthStore.getState().user?.id ?? 'demo'}:${cardId}` }
/** One local fixture read for the Board; no attachment API per visible card. */
export async function readMockBoardCovers(cardIds: string[]) {
  const prefix = `${useAuthStore.getState().user?.id ?? 'demo'}:`
  let fixtures: Fixture[]
  if (memoryTest()) fixtures = [...testFixtures.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => structuredClone(value))
  else {
    const db = await database()
    try {
      fixtures = await new Promise((resolve, reject) => {
        const request = db.transaction('cards').objectStore('cards').getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    } finally { db.close() }
  }
  const ids = new Set(cardIds)
  return new Map(fixtures.filter(item => ids.has(item.snapshot.cardId)).map(item => [item.snapshot.cardId, item.snapshot.coverAttachment]))
}
async function read(cardId: string): Promise<Fixture> {
  const key = fixtureKey(cardId)
  if (memoryTest()) return structuredClone(testFixtures.get(key) ?? { snapshot: { cardId, attachments: [], coverAttachment: null }, files: {} })
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('cards').objectStore('cards').get(key)
      request.onsuccess = () => resolve(request.result ?? { snapshot: { cardId, attachments: [], coverAttachment: null }, files: {} })
      request.onerror = () => reject(request.error)
    })
  } finally { db.close() }
}
async function write(cardId: string, fixture: Fixture, signal: AbortSignal) {
  const key = fixtureKey(cardId)
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
  if (memoryTest()) { testFixtures.set(key, structuredClone(fixture)); return }
  const db = await database()
  try {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('cards', 'readwrite')
      const abort = () => transaction.abort()
      signal.addEventListener('abort', abort, { once: true })
      transaction.objectStore('cards').put(fixture, key)
      transaction.oncomplete = () => { signal.removeEventListener('abort', abort); resolve() }
      transaction.onerror = transaction.onabort = () => { signal.removeEventListener('abort', abort); reject(transaction.error ?? new DOMException('Cancelled', 'AbortError')) }
    })
  } finally { db.close() }
}
function authorize(cardId: string) {
  const board = useBoardStore.getState().boards.find(item => item.lists.some(list => list.cards.some(card => card.id === cardId)))
  if (!board || !canEditAttachments(board.id, cardId)) throw new ApiError('Bạn không có quyền thay đổi đính kèm.', 403)
}
function fileData(file: File, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => reader.abort()
    signal.addEventListener('abort', abort, { once: true })
    const cleanup = () => signal.removeEventListener('abort', abort)
    reader.onload = () => { cleanup(); resolve(String(reader.result)) }
    reader.onerror = () => { cleanup(); reject(reader.error) }
    reader.onabort = () => { cleanup(); reject(new DOMException('Cancelled', 'AbortError')) }
    if (signal.aborted) { cleanup(); reject(new DOMException('Cancelled', 'AbortError')); return }
    reader.readAsDataURL(file)
  })
}
export const mockAttachmentAdapter: AttachmentAdapter = {
  async list(id, signal) { const result = (await read(id)).snapshot; if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); return result },
  async upload(id, file, signal, _progress, asCover = false) {
    authorize(id)
    const error = validateAttachment(file)
    if (error) throw new Error(error)
    if (asCover && !isAttachmentImage(file.type)) throw new ApiError('Chỉ có thể đặt ảnh làm ảnh bìa', 422)
    const data = await fileData(file, signal)
    const fixture = await read(id)
    const fileId = crypto.randomUUID()
    const attachment: AttachmentSnapshot['attachments'][number] = {
      id: fileId, cardId: id, filename: file.name, sizeBytes: file.size,
      mimeType: file.type as AttachmentSnapshot['attachments'][number]['mimeType'],
      uploadedBy: { id: useAuthStore.getState().user?.id ?? null, name: 'Thành viên demo' },
      createdAt: new Date().toISOString(), isImage: isAttachmentImage(file.type), isCover: asCover,
    }
    fixture.files[fileId] = data
    if (asCover) {
      retireCover(fixture)
      fixture.snapshot.coverAttachment = attachment
      fixture.snapshot.attachments = fixture.snapshot.attachments.map(item => ({ ...item, isCover: false }))
      delete fixture.snapshot.coverColor
    } else {
      fixture.snapshot.attachments.push(attachment)
    }
    authorize(id)
    await write(id, fixture, signal)
    return attachment
  },
  async delete(id, fileId, signal) {
    authorize(id)
    const fixture = await read(id)
    fixture.snapshot.attachments = fixture.snapshot.attachments.filter(item => item.id !== fileId)
    if (fixture.snapshot.coverAttachment?.id === fileId) fixture.snapshot.coverAttachment = null
    delete fixture.files[fileId]
    authorize(id)
    await write(id, fixture, signal)
  },
  async setCover(id, fileId, signal) {
    authorize(id)
    const fixture = await read(id)
    const image = fixture.snapshot.attachments.find(item => item.id === fileId && item.isImage)
    if (fileId && !image) throw new Error('Chỉ có thể đặt ảnh làm ảnh bìa')
    retireCover(fixture)
    fixture.snapshot.attachments = fixture.snapshot.attachments.map(item => ({ ...item, isCover: item.id === fileId }))
    fixture.snapshot.coverAttachment = fixture.snapshot.attachments.find(item => item.isCover) ?? null
    delete fixture.snapshot.coverColor
    authorize(id)
    await write(id, fixture, signal)
    return fixture.snapshot.coverAttachment
  },
  async setCoverColor(id, color, signal) {
    authorize(id)
    const fixture = await read(id)
    retireCover(fixture)
    fixture.snapshot.coverAttachment = null
    fixture.snapshot.coverColor = color
    fixture.snapshot.attachments = fixture.snapshot.attachments.map(item => ({ ...item, isCover: false }))
    authorize(id)
    await write(id, fixture, signal)
    return color
  },
  async url(id, fileId, _download, signal) {
    const url = (await read(id)).files[fileId]
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
    if (!url) throw new ApiError('Không tìm thấy file.', 404)
    return { url, expiresIn: 300 }
  },
}
