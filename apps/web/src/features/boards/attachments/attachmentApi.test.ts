// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
import { realAttachmentAdapter } from './attachmentApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { MAX_ATTACHMENT_BYTES, validateAttachment, type Attachment } from './attachment'
import { getCardActivities } from '../activity/activityApi'

const cardId = '04600000-0000-4000-8000-000000000001'
const attachmentId = '04600000-0000-4000-8000-000000000002'
const otherId = '04600000-0000-4000-8000-000000000003'
const empty = { attachments: [], coverAttachment: null }
const metadata: Attachment = { id: attachmentId, cardId, filename: 'image.png', sizeBytes: 3, mimeType: 'image/png',
  uploadedBy: { id: null, name: 'Demo Member' }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: false }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const xhrs: UploadXHR[] = []
class UploadXHR {
  upload = { onprogress: null as null | ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  ontimeout: (() => void) | null = null
  status = 201
  responseText = JSON.stringify({ data: metadata })
  withCredentials = false
  timeout = 0
  open = vi.fn<(method: string, url: string) => void>()
  setRequestHeader = vi.fn<(name: string, value: string) => void>()
  send = vi.fn<(body: FormData) => void>()
  abort = vi.fn(() => this.onabort?.())
  constructor() { xhrs.push(this) }
}
beforeEach(() => {
  xhrs.length = 0
  vi.stubGlobal('XMLHttpRequest', UploadXHR)
  useAuthStore.setState({ isAuthenticated: true, token: `synthetic-${crypto.randomUUID()}` })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('BE multipart attachment HTTP adapter', () => {
  it('accepts exactly 10MiB and rejects unknown/empty MIME and empty files', () => {
    expect(validateAttachment({ size: MAX_ATTACHMENT_BYTES, type: 'application/pdf' })).toBeNull()
    expect(validateAttachment({ size: MAX_ATTACHMENT_BYTES + 1, type: 'image/png' })).toContain('10MB')
    expect(validateAttachment({ size: 1, type: '' })).toContain('Định dạng')
    expect(validateAttachment({ size: 0, type: 'image/png' })).toContain('rỗng')
    for (const type of ['image/webp', 'image/gif', 'text/plain', 'application/zip']) {
      expect(validateAttachment({ size: 1, type })).toContain('Định dạng')
    }
  })
  it('uses multipart progress/auth and reconciles an uncertain write without automatic mutation replay', async () => {
    const calls = vi.fn<typeof fetch>().mockResolvedValue(json({ data: empty }))
    vi.stubGlobal('fetch', calls)
    const file = new File(['png'], 'image.png', { type: 'image/png' })
    const signal = new AbortController().signal, progress = vi.fn()
    const upload = realAttachmentAdapter.upload(cardId, file, signal, progress)
    const rejected = expect(upload).rejects.toThrow('Chưa xác định')
    const xhr = xhrs[0]
    expect(xhr.open).toHaveBeenCalledWith('POST', `/api/cards/${cardId}/attachments`)
    const body = xhr.send.mock.calls[0][0]
    expect([...body.keys()]).toEqual(['file'])
    expect(body.get('file')).toBe(file)
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 })
    expect(progress).toHaveBeenCalledWith(50)
    const headers = new Headers(xhr.setRequestHeader.mock.calls)
    expect(headers.get('Authorization')).toBe(`Bearer ${useAuthStore.getState().token}`)
    expect(!!headers.get('X-Client-Id')).toBe(true)
    expect(headers.has('Content-Type')).toBe(false)
    expect(headers.has('Idempotency-Key')).toBe(false)
    expect(xhr.withCredentials).toBe(true)
    xhr.onerror?.()
    await rejected
    expect(await realAttachmentAdapter.list(cardId, signal)).toEqual({ cardId, ...empty })
    expect(xhrs).toHaveLength(1)
    expect(calls).toHaveBeenCalledOnce()
    expect(calls.mock.calls[0][0]).toBe(`/api/cards/${cardId}/attachments`)
    expect(calls.mock.calls[0][1]?.method ?? 'GET').toBe('GET')
  })
  it('refreshes an expired session and rejects 403 without a mock fallback', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ data: { accessToken: 'refreshed-synthetic-token' } }))
      .mockResolvedValueOnce(json({ data: empty }))
      .mockResolvedValueOnce(json({ message: 'Forbidden' }, 403))
    vi.stubGlobal('fetch', fetch)
    expect(await realAttachmentAdapter.list(cardId, new AbortController().signal)).toEqual({ cardId, ...empty })
    expect(fetch.mock.calls[1][0]).toBe('/api/auth/refresh')
    expect(new Headers(fetch.mock.calls[2][1]?.headers).get('Authorization')).toBe('Bearer refreshed-synthetic-token')
    await expect(realAttachmentAdapter.delete(cardId, attachmentId, new AbortController().signal)).rejects.toMatchObject({ status: 403 })
  })
  it('aborts multipart transport and never accepts a late success after logout', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    vi.stubGlobal('fetch', fetch)
    const request = realAttachmentAdapter.upload(cardId, new File(['png'], 'image.png', { type: 'image/png' }), new AbortController().signal, vi.fn())
    const rejected = expect(request).rejects.toMatchObject({ name: 'AbortError' })
    expect(xhrs).toHaveLength(1)
    useAuthStore.setState({ isAuthenticated: false, token: null })
    xhrs[0].onload?.()
    await rejected
    expect(xhrs[0].abort).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('validates response card/cover identity and URL TTL, and selects download purpose explicitly', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ data: { ...empty, attachments: [{ ...metadata, cardId: otherId }] } }))
      .mockResolvedValueOnce(json({ data: { coverAttachment: { ...metadata, id: otherId, isCover: true } } }))
      .mockResolvedValueOnce(json({ data: { url: 'https://storage.invalid/download', expiresIn: 0 } }))
      .mockResolvedValueOnce(json({ data: { url: 'https://storage.invalid/download', expiresIn: 300 } }))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal
    await expect(realAttachmentAdapter.list(cardId, signal)).rejects.toMatchObject({ status: 502 })
    await expect(realAttachmentAdapter.setCover(cardId, attachmentId, signal)).rejects.toMatchObject({ status: 502 })
    await expect(realAttachmentAdapter.url(cardId, attachmentId, true, signal)).rejects.toMatchObject({ status: 502 })
    expect(await realAttachmentAdapter.url(cardId, attachmentId, true, signal)).toEqual({ url: 'https://storage.invalid/download', expiresIn: 300 })
    expect(fetch.mock.calls[3][0]).toBe(`/api/cards/${cardId}/attachments/${attachmentId}/url?download=true`)
  })
  it.each([
    ['ATTACHMENT_ADDED', true], ['ATTACHMENT_REMOVED', true],
    ['CARD_COVER_UPDATED', false], ['CARD_COVER_REMOVED', false],
  ] as const)('parses %s according to BE-supported Activity events', async (type, supported) => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(json({ data: [{
      id: attachmentId, cardId, actorId: null, actorName: 'Hệ thống', type,
      content: 'Hoạt động từ máy chủ', createdAt: '2026-01-01T00:00:00.000Z',
    }] })))
    if (supported) expect((await getCardActivities(cardId))[0]).toMatchObject({ type, actorId: null })
    else await expect(getCardActivities(cardId)).rejects.toMatchObject({ status: 502 })
  })
  it('waits for upload acknowledgement and accepts nullable uploader metadata', async () => {
    let settled = false
    const request = realAttachmentAdapter.upload(cardId, new File(['png'], 'image.png', { type: 'image/png' }), new AbortController().signal, () => {})
      .then(value => { settled = true; return value })
    xhrs[0].upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 3 })
    await Promise.resolve()
    expect(settled).toBe(false)
    xhrs[0].onload?.()
    expect(await request).toEqual(metadata)
  })
  it('sends a color separately from image metadata and reads it back from the card', async () => {
    const coverColor = '#4271ba'
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(json({ data: { coverColor } }))
      .mockResolvedValueOnce(json({ data: { ...empty, coverColor } }))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal
    expect(await realAttachmentAdapter.setCoverColor(cardId, coverColor, signal)).toBe(coverColor)
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ color: coverColor }) })
    expect(await realAttachmentAdapter.list(cardId, signal)).toEqual({ cardId, ...empty, coverColor })
  })

  it('accepts separate cover metadata and data:null for DELETE attachment/remove cover', async () => {
    const coverAttachment = { ...metadata, isCover: true }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(json({ data: { coverAttachment } }))
      .mockResolvedValueOnce(json({ data: null })).mockResolvedValueOnce(json({ data: null }))
      .mockResolvedValueOnce(json({ data: empty }))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal
    expect(await realAttachmentAdapter.setCover(cardId, attachmentId, signal)).toEqual(coverAttachment)
    expect(fetch.mock.calls[0][1]?.body).toBe(JSON.stringify({ attachmentId }))
    expect(await realAttachmentAdapter.setCover(cardId, null, signal)).toBeNull()
    await realAttachmentAdapter.delete(cardId, attachmentId, signal)
    expect(fetch.mock.calls.slice(1, 3).map(([, init]) => init?.method)).toEqual(['DELETE', 'DELETE'])
    expect(await realAttachmentAdapter.list(cardId, signal)).toEqual({ cardId, ...empty })
  })
})
