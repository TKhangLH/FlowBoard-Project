// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardAttachments } from './CardAttachments'
import { useAttachmentStore } from './attachmentStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { ApiError } from '../../../api'
import type { AttachmentSnapshot } from './attachment'
import type { Board } from '../types/board.types'

const api = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), delete: vi.fn(), setCover: vi.fn(), download: vi.fn() }))
vi.mock('./attachmentApi', () => ({ attachmentApi: () => api }))
const file = { id: 'image', cardId: 'card', name: 'design.png', size: 100, mimeType: 'image/png' as const,
  uploadedBy: { id: 'member', name: 'Demo Member' }, createdAt: '2026-01-01T00:00:00.000Z', thumbnail: null }
const empty = (cardId = 'card'): AttachmentSnapshot => ({ cardId, attachments: [], cover: null })
const attached = (): AttachmentSnapshot => ({ ...empty(), attachments: [file] })
const covered = (): AttachmentSnapshot => ({ ...attached(), cover: { attachmentId: file.id, url: 'https://fixtures.invalid/image.png', expiresAt: null } })
const initial = (): Board => ({ id: 'board', name: 'Demo', workspaceId: 'workspace', role: 'Member', lists: [
  { id: 'todo', title: 'To do', cards: [{ id: 'card', title: 'Design' }, { id: 'other', title: 'Other' }] },
] })
const board = () => useBoardStore.getState().boards[0]
const current = () => board().lists.flatMap(list => list.cards)[0]
function mount(onSaved = vi.fn()) {
  return { ...render(<CardAttachments board={board()} card={current()} onSaved={onSaved} />), onSaved }
}
const choose = (file = new File(['png'], 'design.png', { type: 'image/png' })) => fireEvent.change(screen.getByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)'), { target: { files: [file] } })
beforeEach(() => {
  vi.resetAllMocks()
  useBoardStore.setState({ boards: [initial()] })
  useAuthStore.setState({ isAuthenticated: true, token: 'synthetic-test-token' })
  useAttachmentStore.setState({ cards: {} })
  api.list.mockImplementation(async (id: string) => empty(id))
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('PBI-046 attachments', () => {
  it('only displays an attachment after upload confirmation, reports progress and refreshes activity', async () => {
    let finish!: (data: AttachmentSnapshot) => void
    api.upload.mockImplementation((_id, _file, _signal, progress) => { progress(45); return new Promise(resolve => { finish = resolve }) })
    const { onSaved } = mount()
    await screen.findByText('Chưa có file đính kèm.')
    choose()
    await screen.findByText('Đang tải lên 45%')
    expect(screen.queryByText('design.png')).toBeNull()
    choose()
    expect(api.upload).toHaveBeenCalledTimes(1)
    await act(async () => finish(attached()))
    expect(screen.getByText('design.png')).toBeTruthy()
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
  it('retries the retained file after a network error', async () => {
    api.upload.mockRejectedValueOnce(new TypeError('Mất kết nối')).mockResolvedValueOnce(attached())
    mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await screen.findByText('Mất kết nối')
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await screen.findByText('design.png')
    expect(api.upload.mock.calls[0][1]).toBe(api.upload.mock.calls[1][1])
  })
  it('allows Observer reads/downloads and denies mutation at the state boundary', async () => {
    useBoardStore.setState({ boards: [{ ...initial(), role: 'Observer' }] })
    api.list.mockResolvedValue(attached())
    mount(); await screen.findByText('design.png')
    expect(screen.getByRole('button', { name: 'Tải xuống' })).toBeTruthy()
    expect(screen.queryByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)')).toBeNull()
    expect(screen.queryByRole('button', { name: /Xóa design/ })).toBeNull()
    expect(await useAttachmentStore.getState().mutate('board', 'card', (adapter, signal, progress) => adapter.upload('card', new File(['x'], 'x.png'), signal, progress))).toBe(false)
    expect(api.upload).not.toHaveBeenCalled()
  })
  it('handles 403 without inventing success and blocks subsequent changes', async () => {
    api.upload.mockRejectedValue(new ApiError('Forbidden', 403))
    const { onSaved } = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await screen.findByText('Quyền truy cập đã thay đổi. Hãy mở lại bảng để kiểm tra quyền.')
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)')).toBeNull()
  })
  it('ignores a late response after switching cards and aborts transport', async () => {
    let finish!: (data: AttachmentSnapshot) => void
    api.upload.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
    const signal = api.upload.mock.calls[0][2] as AbortSignal
    view.rerender(<CardAttachments board={board()} card={board().lists[0].cards[1]} onSaved={view.onSaved} />)
    await screen.findByText('Chưa có file đính kèm.')
    const coversBeforeLateResponse = new Map(board().lists.flatMap(list => list.cards.map(card =>
      [card.id, structuredClone(card.cover)] as const)))
    expect(coversBeforeLateResponse.get('card')).toBeNull()
    expect(coversBeforeLateResponse.get('other')).toBeNull()
    await act(async () => finish(covered()))
    expect(signal.aborted).toBe(true)
    expect(current().cover).toBeNull()
    for (const card of board().lists.flatMap(list => list.cards)) {
      expect(card.cover).toEqual(coversBeforeLateResponse.get(card.id))
    }
    expect(screen.queryByText('design.png')).toBeNull()
    expect(view.onSaved).not.toHaveBeenCalled()
  })
  it('cancels on unmount and on a role downgrade in the current session', async () => {
    api.upload.mockReturnValue(new Promise(() => {}))
    const view = mount(); await screen.findByText('Chưa có file đính kèm.')
    choose(); await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
    await act(async () => useBoardStore.setState({ boards: [{ ...board(), role: 'Observer' }] }))
    expect((api.upload.mock.calls[0][2] as AbortSignal).aborted).toBe(true)
    view.unmount()
    expect(useAttachmentStore.getState().cards.card.pending).toBe(false)
  })
  it('sets/removes cover without removing the attachment and confirms deletion of a current cover', async () => {
    api.list.mockResolvedValue(attached())
    api.setCover.mockResolvedValueOnce(covered()).mockResolvedValueOnce(attached()).mockResolvedValueOnce(covered())
    api.delete.mockResolvedValue(empty())
    const { onSaved } = mount(); await screen.findByText('design.png')
    fireEvent.click(screen.getByRole('button', { name: 'Đặt làm ảnh bìa' }))
    await screen.findByRole('button', { name: 'Gỡ ảnh bìa' })
    expect(current().cover?.attachmentId).toBe('image')
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ ảnh bìa' }))
    await waitFor(() => expect(current().cover).toBeNull())
    expect(screen.getByText('design.png')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đặt làm ảnh bìa' }))
    await screen.findByRole('button', { name: 'Gỡ ảnh bìa' })
    fireEvent.click(screen.getByRole('button', { name: 'Xóa design.png' }))
    expect(api.delete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa' }))
    await screen.findByText('Chưa có file đính kèm.')
    expect(current().cover).toBeNull()
    expect(onSaved).toHaveBeenCalledTimes(4)
  })
  it('invalidates responses from an earlier login session', async () => {
    let finish!: (data: AttachmentSnapshot) => void
    api.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    mount()
    await act(async () => useAuthStore.setState({ token: 'another-synthetic-session' }))
    await screen.findByText('Chưa có file đính kèm.')
    await act(async () => finish(covered()))
    expect(current().cover).toBeNull()
    expect(screen.queryByText('design.png')).toBeNull()
  })
})
