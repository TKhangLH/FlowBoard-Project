// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
import { realAttachmentAdapter as api } from './attachmentApi'
import { getAttachmentUrl } from './attachmentUrls'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { activitySchema } from '../activity/activityApi'
import { attachmentDtoSchema, ATTACHMENT_MIMES } from './attachment'

const cardId = '04600000-0000-4000-8000-000000000011'
const id = '04600000-0000-4000-8000-000000000012'
const metadata = { id, cardId, filename: 'image.png', sizeBytes: 3, mimeType: 'image/png',
  uploadedBy: { id: null, name: 'Thành viên' }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: false }
const json = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status })
const signal = () => new AbortController().signal
const instances: MultipartXHR[] = []
class MultipartXHR {
  upload = { onprogress: null as null | ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null
  status = 201
  responseText = JSON.stringify({ data: metadata })
  withCredentials = false
  timeout = 0
  open = vi.fn()
  setRequestHeader = vi.fn()
  send = vi.fn()
  abort = vi.fn(() => this.onabort?.())
  constructor() { instances.push(this) }
}
beforeEach(() => {
  instances.length = 0
  vi.stubGlobal('XMLHttpRequest', MultipartXHR)
  useAuthStore.setState({ isAuthenticated: true, token: `synthetic-${crypto.randomUUID()}` })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
describe('actual BE multipart attachment contract', () => {
  it('sends exactly file in FormData, preserves auth/client ID, reports bytes and waits for server acknowledgement', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    const progress = vi.fn(), file = new File(['png'], 'image.png', { type: 'image/png' })
    let complete = false
    const upload = api.upload(cardId, file, signal(), progress).then(value => { complete = true; return value })
    const xhr = instances[0]
    expect(xhr.open).toHaveBeenCalledWith('POST', `/api/cards/${cardId}/attachments`)
    const body = xhr.send.mock.calls[0][0] as FormData
    expect([...body.keys()]).toEqual(['file'])
    expect(body.get('file')).toBe(file)
    const headers = new Headers(xhr.setRequestHeader.mock.calls as [string, string][])
    expect(headers.get('authorization')).toBe(`Bearer ${useAuthStore.getState().token}`)
    expect(!!headers.get('x-client-id')).toBe(true)
    expect(headers.has('content-type')).toBe(false)
    expect(headers.has('idempotency-key')).toBe(false)
    expect(xhr.withCredentials).toBe(true)
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 })
    expect(progress).toHaveBeenLastCalledWith(50)
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 2 })
    await Promise.resolve()
    expect(complete).toBe(false)
    xhr.onload?.()
    expect(await upload).toEqual(metadata)
    expect(fetch).not.toHaveBeenCalled()
  })
  it('refreshes only on explicit 401 and replays multipart with the refreshed session', async () => {
    const fetch = vi.fn(async (_path: string, _init: RequestInit) => json({ accessToken: 'synthetic-refreshed' }))
    vi.stubGlobal('fetch', fetch)
    const upload = api.upload(cardId, new File(['png'], 'image.png', { type: 'image/png' }), signal(), () => {})
    instances[0].status = 401; instances[0].responseText = '{}'; instances[0].onload?.()
    await vi.waitFor(() => expect(instances).toHaveLength(2))
    expect(fetch.mock.calls[0][0]).toBe('/api/auth/refresh')
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'include', method: 'POST' })
    expect(new Headers(instances[1].setRequestHeader.mock.calls as [string, string][]).get('authorization')).toBe('Bearer synthetic-refreshed')
    instances[1].onload?.()
    expect(await upload).toEqual(metadata)
    expect(useAuthStore.getState().token).toBe('synthetic-refreshed')
  })
  it.each(['network', 'timeout'])('does not automatically replay POST on uncertain %s failure', async kind => {
    const upload = api.upload(cardId, new File(['png'], 'image.png', { type: 'image/png' }), signal(), () => {})
    const rejected = expect(upload).rejects.toThrow('Chưa xác định')
    if (kind === 'network') instances[0].onerror?.(); else instances[0].ontimeout?.()
    await rejected
    expect(instances).toHaveLength(1)
  })
  it('aborts transport on cancellation and ignores a later successful response', async () => {
    const controller = new AbortController()
    const upload = api.upload(cardId, new File(['png'], 'image.png', { type: 'image/png' }), controller.signal, () => {})
    const rejected = expect(upload).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort(); instances[0].onload?.()
    await rejected
    expect(instances[0].abort).toHaveBeenCalledOnce()
  })
  it('aborts transport when the account/session changes', async () => {
    const upload = api.upload(cardId, new File(['png'], 'image.png', { type: 'image/png' }), signal(), () => {})
    const rejected = expect(upload).rejects.toMatchObject({ name: 'AbortError' })
    useAuthStore.setState({ isAuthenticated: false, token: null })
    instances[0].onload?.(); await rejected
    expect(instances[0].abort).toHaveBeenCalledOnce()
  })
  it.each([403, 404, 413, 415, 422, 503])('surfaces HTTP %i without mock success or POST replay', async status => {
    const upload = api.upload(cardId, new File(['png'], 'image.png', { type: 'image/png' }), signal(), () => {})
    const rejected = expect(upload).rejects.toMatchObject({ status })
    instances[0].status = status; instances[0].responseText = JSON.stringify({ error: { message: 'Synthetic failure' } }); instances[0].onload?.()
    await rejected; expect(instances).toHaveLength(1)
  })
  it('parses real list/cover/null DELETE envelopes and validates cross-card metadata', async () => {
    const cover = { ...metadata, isCover: true }
    const fetch = vi.fn().mockResolvedValueOnce(json({ attachments: [cover], coverAttachment: cover }))
      .mockResolvedValueOnce(json({ coverAttachment: cover })).mockResolvedValueOnce(json(null)).mockResolvedValueOnce(json(null))
      .mockResolvedValueOnce(json({ attachments: [{ ...metadata, cardId: crypto.randomUUID() }], coverAttachment: null }))
    vi.stubGlobal('fetch', fetch)
    expect(await api.list(cardId, signal())).toEqual({ cardId, attachments: [cover], coverAttachment: cover })
    expect(await api.setCover(cardId, id, signal())).toEqual(cover)
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ attachmentId: id })
    expect(await api.setCover(cardId, null, signal())).toBeNull()
    expect(await api.delete(cardId, id, signal())).toBeUndefined()
    expect(fetch.mock.calls.slice(2, 4).map(call => call[1].method)).toEqual(['DELETE', 'DELETE'])
    await expect(api.list(cardId, signal())).rejects.toMatchObject({ status: 502 })
  })
  it('accepts nullable uploader/actor IDs and only PDF/PNG/JPEG and BE attachment events', () => {
    expect(attachmentDtoSchema.parse(metadata).uploadedBy.id).toBeNull()
    expect(ATTACHMENT_MIMES).toEqual(['application/pdf', 'image/png', 'image/jpeg'])
    for (const type of ['ATTACHMENT_ADDED', 'ATTACHMENT_REMOVED']) {
      expect(activitySchema.safeParse({ id, cardId, actorId: null, actorName: 'Hệ thống', type, content: 'Synthetic', createdAt: metadata.createdAt }).success).toBe(true)
    }
    expect(activitySchema.safeParse({ id, cardId, actorId: null, actorName: 'Synthetic', type: 'CARD_COVER_UPDATED', content: '', createdAt: metadata.createdAt }).success).toBe(false)
  })
})
describe('signed URL memory cache using the real URL endpoint contract', () => {
  it('rejects a cache hit if the session changes before the consumer receives it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ url: 'https://storage.invalid/synthetic-cached', expiresIn: 300 })))
    await getAttachmentUrl(cardId, id, false, signal())
    const cached = getAttachmentUrl(cardId, id, false, signal())
    const rejected = expect(cached).rejects.toMatchObject({ name: 'AbortError' })
    useAuthStore.setState({ token: 'synthetic-switched-before-delivery' })
    await rejected
  })
  it('deduplicates, separates preview/download, renews at TTL and clears on session change', async () => {
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const fetch = vi.fn(async (_path: string) => json({ url: `https://storage.invalid/synthetic-${fetch.mock.calls.length}`, expiresIn: 300 }))
    vi.stubGlobal('fetch', fetch)
    const [a, b] = await Promise.all([getAttachmentUrl(cardId, id, false, signal()), getAttachmentUrl(cardId, id, false, signal())])
    expect(a).toBe(b); expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0][0]).toBe(`/api/cards/${cardId}/attachments/${id}/url?download=false`)
    expect(await getAttachmentUrl(cardId, id, true, signal())).not.toBe(a)
    expect(fetch.mock.calls[1][0]).toContain('download=true')
    now += 300000
    expect(await getAttachmentUrl(cardId, id, false, signal())).not.toBe(a)
    expect(fetch).toHaveBeenCalledTimes(3)
    useAuthStore.setState({ token: 'synthetic-other-session' })
    await getAttachmentUrl(cardId, id, false, signal())
    expect(fetch).toHaveBeenCalledTimes(4)
  })
  it('keeps a shared URL request alive while another consumer still needs it', async () => {
    let resolve!: (value: Response) => void
    const fetch = vi.fn((_path: string, _init: RequestInit) => new Promise<Response>(done => { resolve = done }))
    vi.stubGlobal('fetch', fetch)
    const controller = new AbortController()
    const a = getAttachmentUrl(cardId, id, false, controller.signal), b = getAttachmentUrl(cardId, id, false, signal())
    const rejected = expect(a).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    controller.abort(); await rejected
    expect(fetch.mock.calls[0][1].signal?.aborted).toBe(false)
    resolve(json({ url: 'https://storage.invalid/synthetic-shared', expiresIn: 300 }))
    expect((await b).expiresAt > Date.now()).toBe(true)
  })
  it('rejects old absolute-expiry DTOs and invalid TTLs', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({ url: 'https://storage.invalid/x', expiresAt: '2099-01-01T00:00:00Z' }))
      .mockResolvedValueOnce(json({ url: 'https://storage.invalid/x', expiresIn: 0 }))
    vi.stubGlobal('fetch', fetch)
    await expect(api.url(cardId, id, true, signal())).rejects.toMatchObject({ status: 502 })
    await expect(api.url(cardId, id, false, signal())).rejects.toMatchObject({ status: 502 })
  })
})
