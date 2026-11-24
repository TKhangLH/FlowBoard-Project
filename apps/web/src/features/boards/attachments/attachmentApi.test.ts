// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))
import { realAttachmentAdapter } from './attachmentApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { MAX_ATTACHMENT_BYTES, validateAttachment } from './attachment'
import { getCardActivities } from '../activity/activityApi'

const cardId = '04600000-0000-4000-8000-000000000001'
const empty = { cardId, attachments: [], cover: null }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const xhrs: UploadXHR[] = []
class UploadXHR {
  upload = { onprogress: null as null | ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  status = 200
  open = vi.fn()
  setRequestHeader = vi.fn()
  send = vi.fn()
  abort = vi.fn(() => this.onabort?.())
  constructor() { xhrs.push(this) }
}
beforeEach(() => {
  xhrs.length = 0
  vi.stubGlobal('XMLHttpRequest', UploadXHR)
  useAuthStore.setState({ isAuthenticated: true, token: 'synthetic-token' })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
describe('proposed attachment HTTP adapter', () => {
  it('accepts exactly 10MiB and rejects unknown/empty MIME and empty files', () => {
    expect(validateAttachment({ size: MAX_ATTACHMENT_BYTES, type: 'application/pdf' })).toBeNull()
    expect(validateAttachment({ size: MAX_ATTACHMENT_BYTES + 1, type: 'image/png' })).toContain('10MB')
    expect(validateAttachment({ size: 1, type: '' })).toContain('Định dạng')
    expect(validateAttachment({ size: 0, type: 'image/png' })).toContain('rỗng')
  })
  it('uses signed upload progress, sends auth only to API, and retries with the same idempotency key', async () => {
    const calls = vi.fn(async (url: string) => url.endsWith('/complete') ? json({ data: empty }) : json({ data: {
      uploadId: 'ticket', uploadUrl: 'https://storage.invalid/signed', expiresAt: '2099-01-01T00:00:00.000Z',
    } }))
    vi.stubGlobal('fetch', calls)
    const file = new File(['png'], 'image.png', { type: 'image/png' })
    const signal = new AbortController().signal
    const progress = vi.fn()
    const first = realAttachmentAdapter.upload(cardId, file, signal, progress)
    const rejected = expect(first).rejects.toThrow('Mất kết nối')
    await vi.waitFor(() => expect(xhrs).toHaveLength(1))
    xhrs[0].upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 })
    expect(progress).toHaveBeenCalledWith(50)
    expect(xhrs[0].setRequestHeader.mock.calls).toEqual([['Content-Type', 'image/png']])
    xhrs[0].onerror?.()
    await rejected
    const retry = realAttachmentAdapter.upload(cardId, file, signal, progress)
    await vi.waitFor(() => expect(xhrs).toHaveLength(2))
    xhrs[1].onload?.()
    expect(await retry).toEqual(empty)
    const allCalls = calls.mock.calls as unknown as [string, RequestInit][]
    const headers = allCalls.slice(0, 2).map(([, init]) => new Headers(init.headers))
    expect(headers[0].get('Authorization')).toBe('Bearer synthetic-token')
    expect(headers[0].get('Idempotency-Key')).toBe(headers[1].get('Idempotency-Key'))
    expect(allCalls.at(-1)?.[0]).toContain('/uploads/ticket/complete')
  })
  it('refreshes an expired session and rejects 403 without a mock fallback', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ data: { accessToken: 'refreshed-synthetic-token' } }))
      .mockResolvedValueOnce(json({ data: empty }))
      .mockResolvedValueOnce(json({ message: 'Forbidden' }, 403))
    vi.stubGlobal('fetch', fetch)
    expect(await realAttachmentAdapter.list(cardId, new AbortController().signal)).toEqual(empty)
    expect(fetch.mock.calls[1][0]).toBe('/api/auth/refresh')
    expect(new Headers(fetch.mock.calls[2][1].headers).get('Authorization')).toBe('Bearer refreshed-synthetic-token')
    await expect(realAttachmentAdapter.delete(cardId, 'file', new AbortController().signal)).rejects.toMatchObject({ status: 403 })
  })
  it('aborts storage transport and never confirms after logout', async () => {
    const fetch = vi.fn(async () => json({ data: { uploadId: 'ticket', uploadUrl: 'https://storage.invalid/signed', expiresAt: '2099-01-01T00:00:00.000Z' } }))
    vi.stubGlobal('fetch', fetch)
    const controller = new AbortController()
    const request = realAttachmentAdapter.upload(cardId, new File(['x'], 'image.png', { type: 'image/png' }), controller.signal, vi.fn())
    const rejected = expect(request).rejects.toThrow()
    await vi.waitFor(() => expect(xhrs).toHaveLength(1))
    useAuthStore.setState({ isAuthenticated: false, token: null })
    xhrs[0].onload?.()
    await rejected
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('validates response card/cover identity and signed download expiry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ data: { ...empty, cardId: 'another-card' } }))
      .mockResolvedValueOnce(json({ data: { ...empty, cover: { attachmentId: 'missing', url: 'https://fixtures.invalid/x.png', expiresAt: null } } }))
      .mockResolvedValueOnce(json({ data: { url: 'https://storage.invalid/download', expiresAt: '2020-01-01T00:00:00.000Z' } })))
    const signal = new AbortController().signal
    await expect(realAttachmentAdapter.list(cardId, signal)).rejects.toMatchObject({ status: 502 })
    await expect(realAttachmentAdapter.setCover(cardId, 'missing', signal)).rejects.toMatchObject({ status: 502 })
    await expect(realAttachmentAdapter.download(cardId, 'file', signal)).rejects.toThrow('hết hạn')
  })
  it.each(['CARD_ATTACHMENT_ADDED', 'CARD_ATTACHMENT_DELETED', 'CARD_COVER_UPDATED', 'CARD_COVER_REMOVED'])('reads proposed %s activity events from the server', async type => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: [{
      id: '04600000-0000-4000-8000-000000000002', cardId,
      actorId: '04600000-0000-4000-8000-000000000003', actorName: 'Demo Member', type,
      content: 'Hoạt động từ máy chủ', createdAt: '2026-01-01T00:00:00.000Z',
    }] })))
    expect((await getCardActivities(cardId))[0].type).toBe(type)
  })
})
