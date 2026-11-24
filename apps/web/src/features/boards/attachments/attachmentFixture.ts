import { ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'
import { isAttachmentImage, validateAttachment, type AttachmentAdapter, type AttachmentSnapshot } from './attachment'

// Explicit mock-only fixture, isolated from the production adapter. IndexedDB
// persists synthetic bytes across reloads without localStorage's small quota.
type Fixture = { snapshot: AttachmentSnapshot; files: Record<string, string> }
const testFixtures = new Map<string, Fixture>()
const memoryTest = () => import.meta.env.MODE === 'test' && typeof indexedDB === 'undefined'
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('flowboard-pbi046-fixture', 1)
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
  return new Map(fixtures.filter(item => ids.has(item.snapshot.cardId)).map(item => [item.snapshot.cardId, item.snapshot.cover]))
}
async function read(cardId: string): Promise<Fixture> {
  const key = fixtureKey(cardId)
  if (memoryTest()) return structuredClone(testFixtures.get(key) ?? { snapshot: { cardId, attachments: [], cover: null }, files: {} })
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('cards').objectStore('cards').get(key)
      request.onsuccess = () => resolve(request.result ?? { snapshot: { cardId, attachments: [], cover: null }, files: {} })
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
  if (!canBoard(normalizeBoardRole(board?.role), 'card:update')) throw new ApiError('Bạn không có quyền thay đổi đính kèm.', 403)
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
  async list(id) { return (await read(id)).snapshot },
  async upload(id, file, signal) {
    authorize(id)
    const error = validateAttachment(file)
    if (error) throw new Error(error)
    const data = await fileData(file, signal)
    const fixture = await read(id)
    const fileId = crypto.randomUUID()
    fixture.files[fileId] = data
    fixture.snapshot.attachments.push({
      id: fileId, cardId: id, name: file.name, size: file.size, mimeType: file.type as AttachmentSnapshot['attachments'][number]['mimeType'],
      uploadedBy: { id: 'mock-member', name: 'Thành viên demo' }, createdAt: new Date().toISOString(),
      thumbnail: isAttachmentImage(file.type) ? { url: data, expiresAt: null } : null,
    })
    authorize(id)
    await write(id, fixture, signal)
    return fixture.snapshot
  },
  async delete(id, fileId, signal) {
    authorize(id)
    const fixture = await read(id)
    fixture.snapshot.attachments = fixture.snapshot.attachments.filter(item => item.id !== fileId)
    if (fixture.snapshot.cover?.attachmentId === fileId) fixture.snapshot.cover = null
    delete fixture.files[fileId]
    await write(id, fixture, signal)
    return fixture.snapshot
  },
  async setCover(id, fileId, signal) {
    authorize(id)
    const fixture = await read(id)
    const image = fixture.snapshot.attachments.find(item => item.id === fileId && isAttachmentImage(item.mimeType))
    if (fileId && !image) throw new Error('Chỉ ảnh đã đính kèm mới được làm ảnh bìa.')
    fixture.snapshot.cover = image ? { attachmentId: image.id, url: fixture.files[image.id], expiresAt: null } : null
    await write(id, fixture, signal)
    return fixture.snapshot
  },
  async download(id, fileId) {
    const url = (await read(id)).files[fileId]
    if (!url) throw new ApiError('Không tìm thấy file.', 404)
    return url
  },
}
