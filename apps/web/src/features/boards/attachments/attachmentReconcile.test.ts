// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const api = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), delete: vi.fn(), setCover: vi.fn(), url: vi.fn() }))
vi.mock('./attachmentApi', () => ({ attachmentApi: () => api }))
vi.mock('./coverData', () => ({ refreshBoardCovers: vi.fn(async () => {}) }))
import { useAttachmentStore as store } from './attachmentStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import { ApiError } from '../../../api'
import { confirmCover, coverReadRevision, preserveNewerCovers } from './attachmentCoverState'
import { getAttachmentUrl } from './attachmentUrls'
import type { AttachmentSnapshot } from './attachment'
import type { Board } from '../types/board.types'

const cardId = 'card', nextId = 'next'
const file = { id: 'image', cardId, filename: 'image.png', sizeBytes: 3, mimeType: 'image/png' as const,
  uploadedBy: { id: null, name: 'Synthetic' }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: false }
const empty = (id = cardId): AttachmentSnapshot => ({ cardId: id, attachments: [], coverAttachment: null })
const uploaded = (): AttachmentSnapshot => ({ ...empty(), attachments: [file] })
const covered = (): AttachmentSnapshot => ({ ...empty(), attachments: [{ ...file, isCover: true }], coverAttachment: { ...file, isCover: true } })
const board = () => useBoardStore.getState().boards[0]
const cover = (id = cardId) => board().lists[0].cards.find(card => card.id === id)?.coverAttachment
const upload = { kind: 'upload' as const, file: new File(['png'], 'image.png', { type: 'image/png' }) }
beforeEach(() => {
  vi.resetAllMocks()
  useAuthStore.setState({ isAuthenticated: true, token: `synthetic-${crypto.randomUUID()}` })
  useArchiveStore.setState({ boards: {} })
  const initial: Board = { id: 'board', name: 'Synthetic', workspaceId: 'workspace', role: 'Member', lists: [
    { id: 'list', title: 'List', cards: [{ id: cardId, title: 'Card' }, { id: nextId, title: 'Next' }] },
  ] }
  useBoardStore.setState({ boards: [initial] })
  api.list.mockImplementation(async (id: string) => empty(id))
  api.upload.mockResolvedValue(file)
  api.delete.mockResolvedValue(undefined)
  api.setCover.mockResolvedValue(null)
})
afterEach(() => { store.getState().cancel(cardId); store.getState().cancel(nextId) })
describe('attachment write acknowledgement and read reconciliation', () => {
  it('keeps cover A on ATTACHMENT_NOT_FOUND for B and reconciles GET without repeating PUT', async () => {
    const a = covered().coverAttachment!, b = { ...file, id: 'missing-b' }
    api.list.mockResolvedValueOnce({ ...covered(), attachments: [a, b] })
    await store.getState().load('board', cardId)
    api.url.mockImplementation(async (_card: string, id: string) => ({ url: `https://storage.invalid/${id}`, expiresIn: 300 }))
    const cachedA = await getAttachmentUrl(cardId, a.id, false, new AbortController().signal)
    await getAttachmentUrl(cardId, b.id, false, new AbortController().signal)
    let finish!: (value: AttachmentSnapshot) => void
    api.list.mockImplementationOnce(() => new Promise<AttachmentSnapshot>(resolve => { finish = resolve }))
    api.setCover.mockRejectedValueOnce(new ApiError('Synthetic missing B', 404, 'ATTACHMENT_NOT_FOUND'))
    const saved = vi.fn(), mutation = store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: b.id }, saved)
    await vi.waitFor(() => expect(store.getState().cards[cardId].loading).toBe(true))
    expect(cover()).toEqual(a)
    expect(store.getState().cards[cardId].data).toBeUndefined()
    expect(await getAttachmentUrl(cardId, a.id, false, new AbortController().signal)).toBe(cachedA)
    api.url.mockRejectedValueOnce(new ApiError('Synthetic missing B', 404, 'ATTACHMENT_NOT_FOUND'))
    await expect(getAttachmentUrl(cardId, b.id, false, new AbortController().signal)).rejects.toMatchObject({ status: 404 })
    expect(api.url).toHaveBeenCalledTimes(3)
    finish(covered())
    expect(await mutation).toBe(false)
    expect(cover()).toEqual(a)
    expect(store.getState().cards[cardId]).toMatchObject({ data: covered(), needsRefresh: false })
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(api.setCover).toHaveBeenCalledOnce()
    expect(saved).not.toHaveBeenCalled()
  })
  it('keeps cover A and retries GET only if reconciliation after missing B also fails', async () => {
    const a = covered().coverAttachment!, b = { ...file, id: 'missing-b' }
    api.list.mockResolvedValueOnce({ ...covered(), attachments: [a, b] })
    await store.getState().load('board', cardId)
    api.setCover.mockRejectedValueOnce(new ApiError('Synthetic missing B', 404, 'ATTACHMENT_NOT_FOUND'))
    api.list.mockRejectedValueOnce(new TypeError('Synthetic read failure'))
    await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: b.id })
    expect(cover()).toEqual(a)
    expect(store.getState().cards[cardId].needsRefresh).toBe(true)
    expect(await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: a.id })).toBe(false)
    api.list.mockResolvedValueOnce(covered())
    expect(await store.getState().load('board', cardId)).toBe(true)
    expect(cover()).toEqual(a)
    expect(api.setCover).toHaveBeenCalledOnce()
    expect(api.list).toHaveBeenCalledTimes(3)
  })
  it.each(['new mutation', 'new session'])('ignores a late missing-attachment GET after %s', async mode => {
    const a = covered().coverAttachment!, b = { ...file, id: 'missing-b' }
    api.list.mockResolvedValueOnce({ ...covered(), attachments: [a, b] })
    await store.getState().load('board', cardId)
    let finish!: (value: AttachmentSnapshot) => void
    api.list.mockImplementationOnce(() => new Promise<AttachmentSnapshot>(resolve => { finish = resolve }))
    api.setCover.mockRejectedValueOnce(new ApiError('Synthetic missing B', 404, 'ATTACHMENT_NOT_FOUND'))
    const recovery = store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: b.id })
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
    const readSignal = api.list.mock.calls[1][1] as AbortSignal
    if (mode === 'new session') useAuthStore.setState({ token: 'synthetic-recovery-session' })
    else {
      store.getState().cancel(cardId)
      api.list.mockResolvedValueOnce(covered())
      await store.getState().load('board', cardId)
      api.list.mockResolvedValueOnce(uploaded())
      await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: null })
      expect(cover()).toBeNull()
    }
    finish(covered())
    await recovery
    expect(readSignal.aborted).toBe(true)
    if (mode === 'new session') expect(store.getState().cards).toEqual({})
    else {
      expect(cover()).toBeNull()
      expect(store.getState().cards[cardId].data?.coverAttachment).toBeNull()
      expect(api.setCover).toHaveBeenCalledTimes(2)
    }
  })
  it('handles CARD_NOT_FOUND separately and clears the missing card cover without retrying a mutation', async () => {
    api.list.mockResolvedValueOnce(covered())
    await store.getState().load('board', cardId)
    api.setCover.mockRejectedValueOnce(new ApiError('Synthetic missing card', 404, 'CARD_NOT_FOUND'))
    expect(await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: null })).toBe(false)
    expect(cover()).toBeNull()
    expect(store.getState().cards[cardId].data).toBeUndefined()
    expect(api.list).toHaveBeenCalledOnce()
    expect(api.setCover).toHaveBeenCalledOnce()
  })
  it('retains a confirmed upload and retries GET only after refetch fails', async () => {
    const saved = vi.fn()
    await store.getState().load('board', cardId)
    api.list.mockRejectedValueOnce(new TypeError('Synthetic network failure'))
    expect(await store.getState().mutate('board', cardId, upload, saved)).toBe(true)
    expect(store.getState().cards[cardId]).toMatchObject({ needsRefresh: true, data: uploaded() })
    expect(saved).toHaveBeenCalledOnce()
    expect(await store.getState().mutate('board', cardId, upload, saved)).toBe(false)
    api.list.mockResolvedValueOnce(uploaded())
    expect(await store.getState().load('board', cardId)).toBe(true)
    expect(store.getState().cards[cardId].needsRefresh).toBe(false)
    expect(api.upload).toHaveBeenCalledOnce()
    expect(saved).toHaveBeenCalledOnce()
  })
  it('reconciles an uncertain POST without replaying it or manufacturing activity', async () => {
    const saved = vi.fn()
    await store.getState().load('board', cardId)
    api.upload.mockRejectedValueOnce(new TypeError('Synthetic connection reset'))
    expect(await store.getState().mutate('board', cardId, upload, saved)).toBe(false)
    expect(store.getState().cards[cardId].needsRefresh).toBe(true)
    expect(store.getState().cards[cardId].data?.attachments).toEqual([])
    expect(await store.getState().mutate('board', cardId, upload, saved)).toBe(false)
    api.list.mockResolvedValueOnce(uploaded())
    await store.getState().load('board', cardId)
    expect(store.getState().cards[cardId].data).toEqual(uploaded())
    expect(api.upload).toHaveBeenCalledOnce()
    expect(saved).not.toHaveBeenCalled()
  })
  it('clears a deleted cover after data:null acknowledgement even if the read fails, without repeating DELETE', async () => {
    api.list.mockResolvedValueOnce(covered())
    await store.getState().load('board', cardId)
    expect(cover()).toEqual(covered().coverAttachment)
    api.list.mockRejectedValueOnce(new Error('Synthetic read failure'))
    const saved = vi.fn()
    await store.getState().mutate('board', cardId, { kind: 'delete', attachmentId: file.id }, saved)
    expect(cover()).toBeNull()
    expect(store.getState().cards[cardId].data).toEqual(empty())
    expect(store.getState().cards[cardId].needsRefresh).toBe(true)
    await store.getState().load('board', cardId)
    expect(api.delete).toHaveBeenCalledOnce()
    expect(saved).toHaveBeenCalledOnce()
  })
  it('sets/removes cover without deleting the attachment or inventing BE cover activity', async () => {
    api.list.mockResolvedValueOnce(uploaded())
    await store.getState().load('board', cardId)
    const saved = vi.fn()
    api.setCover.mockResolvedValueOnce(covered().coverAttachment)
    api.list.mockResolvedValueOnce(covered())
    await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: file.id }, saved)
    expect(cover()).toEqual(covered().coverAttachment)
    api.list.mockResolvedValueOnce(uploaded())
    await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: null }, saved)
    expect(cover()).toBeNull()
    expect(store.getState().cards[cardId].data?.attachments).toEqual([file])
    expect(saved).not.toHaveBeenCalled()
    expect(api.delete).not.toHaveBeenCalled()
  })
  it('aborts a cancelled upload and ignores its late metadata without altering either card cover', async () => {
    api.list.mockResolvedValueOnce(covered())
    await store.getState().load('board', cardId)
    await store.getState().load('board', nextId)
    const before = [cover(), cover(nextId)]
    let resolve!: (value: typeof file) => void
    api.upload.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const saved = vi.fn(), mutation = store.getState().mutate('board', cardId, upload, saved)
    const transportSignal = api.upload.mock.calls[0][2] as AbortSignal
    store.getState().cancel(cardId)
    resolve({ ...file, id: 'late-file' })
    expect(await mutation).toBe(false)
    expect(transportSignal.aborted).toBe(true)
    expect([cover(), cover(nextId)]).toEqual(before)
    expect(store.getState().cards[nextId].data?.attachments).toEqual([])
    expect(store.getState().cards[cardId].data?.attachments.some(item => item.id === 'late-file')).toBe(false)
    expect(saved).not.toHaveBeenCalled()
  })
  it('aborts and discards writes after a session switch', async () => {
    await store.getState().load('board', cardId)
    let resolve!: (value: typeof file) => void
    api.upload.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const saved = vi.fn(), mutation = store.getState().mutate('board', cardId, upload, saved)
    const transportSignal = api.upload.mock.calls[0][2] as AbortSignal
    useAuthStore.setState({ token: 'synthetic-new-session' })
    resolve(file)
    expect(await mutation).toBe(false)
    expect(transportSignal.aborted).toBe(true)
    expect(store.getState().cards).toEqual({})
    expect(saved).not.toHaveBeenCalled()
  })
  it.each(['Observer', 'archived card', 'archived list', 'archived board'])('enforces %s at the state boundary', async mode => {
    await store.getState().load('board', cardId)
    const current = board()
    useBoardStore.setState({ boards: [{ ...current, role: mode === 'Observer' ? 'Observer' : 'Member',
      isArchived: mode === 'archived board', lists: current.lists.map(list => ({ ...list, isArchived: mode === 'archived list',
        cards: list.cards.map(card => ({ ...card, isArchived: mode === 'archived card' })) })) }] })
    expect(await store.getState().mutate('board', cardId, upload)).toBe(false)
    expect(api.upload).not.toHaveBeenCalled()
  })
  it('handles revoked permissions with 403 and blocks subsequent writes', async () => {
    await store.getState().load('board', cardId)
    api.upload.mockRejectedValueOnce(new ApiError('Synthetic forbidden', 403))
    expect(await store.getState().mutate('board', cardId, upload)).toBe(false)
    expect(store.getState().cards[cardId]).toMatchObject({ forbidden: true, data: undefined })
    expect(await store.getState().mutate('board', cardId, upload)).toBe(false)
    expect(api.upload).toHaveBeenCalledOnce()
  })
  it('rejects a missing or non-image cover before sending a mutation', async () => {
    api.list.mockResolvedValueOnce({ ...empty(), attachments: [{ ...file, mimeType: 'application/pdf', isImage: false }] })
    await store.getState().load('board', cardId)
    expect(await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: file.id })).toBe(false)
    expect(await store.getState().mutate('board', cardId, { kind: 'cover', attachmentId: 'not-attached' })).toBe(false)
    expect(api.setCover).not.toHaveBeenCalled()
  })
  it('invalidates cached URLs when an authoritative read discovers a removed attachment', async () => {
    api.list.mockResolvedValueOnce(uploaded())
    await store.getState().load('board', cardId)
    api.url.mockResolvedValueOnce({ url: 'https://storage.invalid/synthetic', expiresIn: 300 })
    await getAttachmentUrl(cardId, file.id, false, new AbortController().signal)
    await store.getState().load('board', cardId)
    api.url.mockRejectedValueOnce(new ApiError('Synthetic missing file', 404))
    await expect(getAttachmentUrl(cardId, file.id, false, new AbortController().signal)).rejects.toMatchObject({ status: 404 })
    expect(api.url).toHaveBeenCalledTimes(2)
  })
  it('preserves a newer confirmed cover or removal against an older Board read', () => {
    const revision = coverReadRevision()
    confirmCover(cardId, covered().coverAttachment)
    expect(preserveNewerCovers(board().lists, revision)[0].cards[0].coverAttachment).toEqual(covered().coverAttachment)
    const second = coverReadRevision()
    const oldLists = [{ ...board().lists[0], cards: [{ ...board().lists[0].cards[0], coverAttachment: covered().coverAttachment }] }]
    confirmCover(cardId, null)
    expect(preserveNewerCovers(oldLists, second)[0].cards[0].coverAttachment).toBeNull()
  })
})
