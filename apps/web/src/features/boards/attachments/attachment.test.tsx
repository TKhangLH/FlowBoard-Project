// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardAttachments } from './CardAttachments'
import { useAttachmentStore } from './attachmentStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { ApiError } from '../../../api'
import type { Attachment, AttachmentAdapter, AttachmentSnapshot } from './attachment'
import type { Board } from '../types/board.types'

const api = vi.hoisted(() => ({
  list: vi.fn<AttachmentAdapter['list']>(), upload: vi.fn<AttachmentAdapter['upload']>(),
  delete: vi.fn<AttachmentAdapter['delete']>(), setCover: vi.fn<AttachmentAdapter['setCover']>(),
  url: vi.fn<AttachmentAdapter['url']>(),
}))
vi.mock('./attachmentApi', () => ({ attachmentApi: () => api }))
vi.mock('./coverData', () => ({ refreshBoardCovers: vi.fn(async () => {}) }))
const file: Attachment = { id: 'image', cardId: 'card', filename: 'design.png', sizeBytes: 100, mimeType: 'image/png',
  uploadedBy: { id: null, name: 'Demo Member' }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: false }
const empty = (cardId = 'card'): AttachmentSnapshot => ({ cardId, attachments: [], coverAttachment: null })
const attached = (): AttachmentSnapshot => ({ ...empty(), attachments: [file] })
const covered = (): AttachmentSnapshot => ({ ...empty(), attachments: [{ ...file, isCover: true }], coverAttachment: { ...file, isCover: true } })
const initial = (): Board => ({ id: 'board', name: 'Demo', workspaceId: 'workspace', role: 'Member', lists: [
  { id: 'todo', title: 'To do', cards: [{ id: 'card', title: 'Design' }, { id: 'other', title: 'Other' }] },
] })
const board = () => useBoardStore.getState().boards[0]
const current = () => board().lists.flatMap(list => list.cards)[0]
let snapshots: Record<string, AttachmentSnapshot>
function mount(onSaved = vi.fn()) {
  return { ...render(<CardAttachments board={board()} card={current()} onSaved={onSaved} />), onSaved }
}
const choose = (file = new File(['png'], 'design.png', { type: 'image/png' })) => fireEvent.change(screen.getByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)'), { target: { files: [file] } })
beforeEach(() => {
  vi.resetAllMocks()
  useAuthStore.setState({ user: null, isAuthenticated: true, token: `synthetic-${crypto.randomUUID()}` })
  useBoardStore.setState({ boards: [initial()] })
  useArchiveStore.setState({ boards: {} })
  useAttachmentStore.setState({ cards: {} })
  snapshots = { card: empty(), other: empty('other') }
  api.list.mockImplementation(async id => structuredClone(snapshots[id] ?? empty(id)))
  api.url.mockResolvedValue({ url: 'https://fixtures.invalid/image.png', expiresIn: 300 })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('PBI-046 attachments', () => {
  it('opens the image picker immediately and uploads a cover with only one reconciliation read', async () => {
    const cover = { ...file, isCover: true }
    api.upload.mockImplementationOnce(async () => { snapshots.card = { ...empty(), coverAttachment: cover }; return cover })
    api.setCover.mockImplementationOnce(async () => { snapshots.card = empty(); return null })
    const anchor = document.createElement('button')
    const onSaved = vi.fn()
    render(<CardAttachments board={board()} card={current()} onSaved={onSaved} open={false} coverPickerOpen
      coverAnchorRef={{ current: anchor }} onCoverPickerClose={() => {}} />)
    const button = await screen.findByRole('button', { name: 'Đính kèm ảnh' })
    const input = screen.getByLabelText('Chọn ảnh bìa (tối đa 10MB)')
    const click = vi.spyOn(input, 'click')
    fireEvent.click(button)
    expect(click).toHaveBeenCalledOnce()
    expect(input.getAttribute('accept')).toBe('image/png,image/jpeg')

    fireEvent.change(input, { target: { files: [new File(['image'], file.filename, { type: file.mimeType })] } })
    await screen.findByText('Ảnh bìa hiện tại')
    expect(api.upload).toHaveBeenCalledWith('card', expect.any(File), expect.any(AbortSignal), expect.any(Function), true)
    expect(api.setCover).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Tệp đính kèm' })).toBeNull()
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(onSaved).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Gỡ ảnh bìa' }))
    await waitFor(() => expect(current().coverAttachment).toBeNull())
    expect(screen.queryByText(file.filename)).toBeNull()
    expect(screen.queryByRole('region', { name: 'Tệp đính kèm' })).toBeNull()
  })

  it('loads an unopened cover in realtime and coalesces events received during the read', async () => {
    let finish!: (snapshot: AttachmentSnapshot) => void
    api.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { refreshAfterEvent } = useAttachmentStore.getState()
    refreshAfterEvent('board', 'card')
    refreshAfterEvent('board', 'card')
    refreshAfterEvent('board', 'card')
    expect(api.list).toHaveBeenCalledOnce()

    snapshots.card = covered()
    finish(empty())
    await waitFor(() => expect(current().coverAttachment?.id).toBe(file.id))
    expect(api.list).toHaveBeenCalledTimes(2)
  })

  it('deletes a cached file while a background refresh is pending and ignores the stale response', async () => {
    snapshots.card = attached()
    const first = mount()
    await screen.findByText('design.png')
    first.unmount()

    let finishOldRead!: (data: AttachmentSnapshot) => void
    api.list.mockImplementationOnce(() => new Promise(resolve => { finishOldRead = resolve }))
    api.delete.mockImplementationOnce(async () => { snapshots.card = empty() })
    mount()
    const background = api.list.mock.lastCall![1]
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn cho design.png' }))
    const remove = screen.getByRole('menuitem', { name: 'Xóa design.png' }) as HTMLButtonElement
    expect(remove.disabled).toBe(false)
    fireEvent.click(remove)
    const confirm = screen.getByRole('button', { name: 'Xác nhận xóa' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)
    await screen.findByText('Chưa có file đính kèm.')
    expect(background.aborted).toBe(true)
    expect(api.delete).toHaveBeenCalledOnce()
    await act(async () => finishOldRead(attached()))
    expect(screen.queryByText('design.png')).toBeNull()
  })
  it('loads files without showing the section early and keeps loaded files visible while refreshing on reopen', async () => {
    let finish!: (data: AttachmentSnapshot) => void
    api.list.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = () => <CardAttachments board={board()} card={current()} onSaved={vi.fn()} open={false} />
    const first = render(view())
    expect(screen.queryByRole('region', { name: 'Tệp đính kèm' })).toBeNull()
    expect(screen.queryByText('Đang tải đính kèm…')).toBeNull()
    expect(screen.queryByText('Chưa có file đính kèm.')).toBeNull()
    await act(async () => finish(attached()))
    expect(screen.getByText('design.png')).toBeTruthy()
    first.unmount()

    render(view())
    expect(screen.getByText('design.png')).toBeTruthy()
    expect(screen.queryByText('Đang tải đính kèm…')).toBeNull()
    expect(api.list).toHaveBeenCalledTimes(2)
    await act(async () => finish(empty()))
    expect(screen.queryByText('design.png')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Tệp đính kèm' })).toBeNull()
  })
  it('keeps an initially empty card free of the attachment section unless explicitly opened', async () => {
    let finish!: (data: AttachmentSnapshot) => void
    api.list.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = (open: boolean) => <CardAttachments board={board()} card={current()} onSaved={vi.fn()} open={open} />
    const { rerender } = render(view(false))
    expect(screen.queryByRole('region', { name: 'Tệp đính kèm' })).toBeNull()
    rerender(view(true))
    expect(screen.getByText('Đang tải đính kèm…')).toBeTruthy()
    await act(async () => finish(empty()))
    expect(screen.getByText('Chưa có file đính kèm.')).toBeTruthy()
    rerender(view(false))
    expect(screen.queryByRole('region', { name: 'Tệp đính kèm' })).toBeNull()
  })
  it('only displays an attachment after upload confirmation, reports progress and refreshes activity', async () => {
    let finish!: (data: Attachment) => void
    api.upload.mockImplementation((_id, _file, _signal, progress) => { progress(45); return new Promise(resolve => { finish = resolve }) })
    const { onSaved } = mount()
    await screen.findByText('Chưa có file đính kèm.')
    choose()
    await screen.findByText('Đang tải lên 45%')
    expect(screen.queryByText('design.png')).toBeNull()
    choose()
    expect(api.upload).toHaveBeenCalledTimes(1)
    await act(async () => { snapshots.card = attached(); finish(file) })
    expect(screen.getByText('design.png')).toBeTruthy()
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })
  it('rejects oversized and disallowed MIME files before transport', async () => {
    mount(); await screen.findByText('Chưa có file đính kèm.')
    const big = new File(['x'], 'big.pdf', { type: 'application/pdf' })
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 })
    choose(big)
    expect(screen.getByRole('alert').textContent).toContain('Kích thước file không được vượt quá 10MB')
    choose(new File(['exe'], 'bad.exe', { type: 'application/octet-stream' }))
    expect(screen.getByRole('alert').textContent).toContain('Định dạng file không hợp lệ')
    expect(api.upload).not.toHaveBeenCalled()
  })
  it('reconciles GET after an uncertain network result without repeating the upload', async () => {
    api.upload.mockRejectedValueOnce(new TypeError('Synthetic connection lost'))
    const { onSaved } = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await screen.findByText(/Chưa xác định máy chủ đã lưu thay đổi/)
    // Simulate a server write whose response was lost. Retry must discover it by GET.
    snapshots.card = attached()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await screen.findByText('design.png')
    expect(api.upload).toHaveBeenCalledOnce()
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(onSaved).not.toHaveBeenCalled()
  })
  it('allows Observer reads/downloads and denies mutation at the state boundary', async () => {
    useBoardStore.setState({ boards: [{ ...initial(), role: 'Observer' }] })
    snapshots.card = attached()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    mount(); await screen.findByText('design.png')
    expect(screen.queryByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)')).toBeNull()
    expect(screen.queryByRole('button', { name: /Xóa design/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn cho design.png' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Tải xuống' }))
    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(api.url.mock.calls.some(([cardId, id, download]) => cardId === 'card' && id === file.id && download)).toBe(true)
    expect(await useAttachmentStore.getState().mutate('board', 'card', { kind: 'upload', file: new File(['png'], 'x.png', { type: 'image/png' }) })).toBe(false)
    expect(api.upload).not.toHaveBeenCalled()
  })
  it('handles 403 without inventing success and blocks subsequent changes', async () => {
    api.upload.mockRejectedValue(new ApiError('Forbidden', 403))
    const { onSaved } = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await screen.findByText(/Quyền truy cập đã thay đổi hoặc tài nguyên đã lưu trữ/)
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)')).toBeNull()
  })
  it('ignores a late response after switching cards and aborts transport', async () => {
    let finish!: (data: Attachment) => void
    api.upload.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
    const signal = api.upload.mock.calls[0][2]
    view.rerender(<CardAttachments board={board()} card={board().lists[0].cards[1]} onSaved={view.onSaved} />)
    await screen.findByText('Chưa có file đính kèm.')
    const coversBeforeLateResponse = new Map(board().lists.flatMap(list => list.cards.map(card =>
      [card.id, structuredClone(card.coverAttachment)] as const)))
    expect(coversBeforeLateResponse.get('card')).toBeNull()
    expect(coversBeforeLateResponse.get('other')).toBeNull()
    await act(async () => finish(file))
    expect(signal.aborted).toBe(true)
    for (const card of board().lists.flatMap(list => list.cards)) {
      expect(card.coverAttachment).toEqual(coversBeforeLateResponse.get(card.id))
    }
    expect(useAttachmentStore.getState().cards.card.data?.attachments).toEqual([])
    expect(useAttachmentStore.getState().cards.other.data?.attachments).toEqual([])
    expect(screen.queryByText('design.png')).toBeNull()
    expect(view.onSaved).not.toHaveBeenCalled()
  })
  it('cancels on unmount and on a role downgrade in the current session', async () => {
    api.upload.mockReturnValue(new Promise(() => {}))
    const view = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
    await act(async () => useBoardStore.setState({ boards: [{ ...board(), role: 'Observer' }] }))
    expect(api.upload.mock.calls[0][2].aborted).toBe(true)
    view.unmount()
    expect(useAttachmentStore.getState().cards.card.pending).toBe(false)
  })
  it('sets cover without removing the attachment from store', async () => {
    snapshots.card = attached()
    api.setCover.mockImplementation(async (_cardId, id) => { snapshots.card = id ? covered() : attached(); return snapshots.card.coverAttachment })
    api.delete.mockImplementation(async () => { snapshots.card = empty() })
    mount(); await screen.findByText('design.png')
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn cho design.png' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đặt làm ảnh bìa' }))
    await waitFor(() => expect(current().coverAttachment?.id).toBe('image'))
    await waitFor(() => expect(useAttachmentStore.getState().cards.card.pending).toBe(false))
    expect(api.delete).not.toHaveBeenCalled()
  })
  it('invalidates responses from an earlier login session', async () => {
    let finish!: (data: AttachmentSnapshot) => void
    api.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    mount()
    await act(async () => useAuthStore.setState({ token: 'another-synthetic-session' }))
    await screen.findByText('Chưa có file đính kèm.')
    await act(async () => finish(covered()))
    expect(current().coverAttachment).toBeNull()
    expect(screen.queryByText('design.png')).toBeNull()
  })
  it.each(['card', 'list', 'board'] as const)('denies archived %s changes in UI and at the state boundary', async kind => {
    const original = initial()
    useBoardStore.setState({ boards: [{ ...original, isArchived: kind === 'board', lists: original.lists.map(list => ({
      ...list, isArchived: kind === 'list', cards: list.cards.map(card => ({ ...card, isArchived: kind === 'card' })),
    })) }] })
    mount(); await screen.findByText('Chưa có file đính kèm.')
    expect(screen.queryByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)')).toBeNull()
    expect(await useAttachmentStore.getState().mutate('board', 'card', { kind: 'upload', file: new File(['png'], 'x.png', { type: 'image/png' }) })).toBe(false)
    expect(api.upload).not.toHaveBeenCalled()
  })
  it('retries only reads after an acknowledged upload whose refetch failed', async () => {
    api.upload.mockImplementation(async () => { snapshots.card = attached(); api.list.mockRejectedValueOnce(new TypeError('Synthetic read failure')); return file })
    const { onSaved } = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose()
    await screen.findByText('Thay đổi đã được lưu, nhưng chưa tải lại được dữ liệu. Thử lại chỉ làm mới danh sách.')
    expect(screen.getByText('design.png')).toBeTruthy()
    expect(onSaved).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(useAttachmentStore.getState().cards.card.needsRefresh).toBe(false))
    expect(api.upload).toHaveBeenCalledOnce()
    expect(api.list).toHaveBeenCalledTimes(3)
    expect(onSaved).toHaveBeenCalledOnce()
  })
})
