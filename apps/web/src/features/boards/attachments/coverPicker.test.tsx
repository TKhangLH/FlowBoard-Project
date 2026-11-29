// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardDetailsModal } from '../components/CardDetailsModal'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useAttachmentStore } from './attachmentStore'
import type { Attachment, AttachmentAdapter, AttachmentSnapshot } from './attachment'
import type { Board } from '../types/board.types'
import { ApiError } from '../../../api'

const api = vi.hoisted(() => ({ list: vi.fn<AttachmentAdapter['list']>(), upload: vi.fn<AttachmentAdapter['upload']>(),
  delete: vi.fn<AttachmentAdapter['delete']>(), setCover: vi.fn<AttachmentAdapter['setCover']>(),
  setCoverColor: vi.fn<AttachmentAdapter['setCoverColor']>(), url: vi.fn<AttachmentAdapter['url']>() }))
vi.mock('./attachmentApi', () => ({ attachmentApi: () => api }))
vi.mock('./coverData', () => ({ refreshBoardCovers: vi.fn(async () => {}) }))
vi.mock('../checklists/CardChecklists', () => ({ CardChecklists: () => null }))
vi.mock('../due-date/CardDueDate', () => ({ CardDueDate: () => null }))
vi.mock('../assignees/CardMembers', () => ({ CardMembers: () => null }))
vi.mock('../labels/CardLabels', () => ({ CardLabels: () => null }))
vi.mock('../components/CardActivity', () => ({ CardActivity: () => null }))
vi.mock('../components/CardHeader', () => ({ CardHeader: () => null }))

const image: Attachment = { id: 'a', cardId: 'card', filename: 'anh-a.png', mimeType: 'image/png', sizeBytes: 8,
  uploadedBy: { id: null, name: 'Thành viên mẫu' }, createdAt: '2026-11-25T00:00:00.000Z', isImage: true, isCover: true }
const second: Attachment = { ...image, id: 'b', filename: 'anh-b.png', isCover: false }
const pdf: Attachment = { ...image, id: 'pdf', filename: 'tai-lieu.pdf', mimeType: 'application/pdf', isImage: false, isCover: false }
const initial = (): Board => ({ id: 'board', name: 'Bảng mẫu', workspaceId: 'workspace', role: 'Member',
  lists: [{ id: 'list', title: 'Đang làm', cards: [{ id: 'card', title: 'Thẻ mẫu', coverAttachment: image }] }] })
let snapshot: AttachmentSnapshot
const showModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
function Host({ onClose }: { onClose: () => void }) {
  const board = useBoardStore(state => state.boards[0])
  return <CardDetailsModal board={board} card={board.lists[0].cards[0]} onClose={onClose} />
}
function mount() { const onClose = vi.fn(); return { ...render(<Host onClose={onClose} />), onClose } }

beforeEach(() => {
  vi.resetAllMocks()
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.open = false } })
  useAuthStore.setState({ user: null, token: `synthetic-${crypto.randomUUID()}`, isAuthenticated: true })
  useBoardStore.setState({ boards: [initial()] })
  useArchiveStore.setState({ boards: {} })
  useAttachmentStore.setState({ cards: {} })
  snapshot = { cardId: 'card', attachments: [image, second, pdf], coverAttachment: image }
  api.list.mockImplementation(async () => structuredClone(snapshot))
  api.url.mockResolvedValue({ url: 'https://fixtures.invalid/synthetic.png', expiresIn: 300 })
  api.setCover.mockImplementation(async (_cardId, id) => {
    const cover = id === null ? null : { ...snapshot.attachments.find(file => file.id === id)!, isCover: true }
    snapshot = { ...snapshot, attachments: snapshot.attachments.map(file => ({ ...file, isCover: file.id === id })), coverAttachment: cover }
    return cover
  })
})
afterEach(() => {
  cleanup(); vi.restoreAllMocks()
  if (showModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (close) Object.defineProperty(HTMLDialogElement.prototype, 'close', close)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

describe('separate attachment and cover sidebar actions', () => {
  it('shows a missing color migration once without blocking image changes', async () => {
    api.setCoverColor.mockRejectedValueOnce(new ApiError('Synthetic schema error', 503, 'COVER_COLOR_UNAVAILABLE'))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    const alternativeImage = await screen.findByRole('button', { name: 'Đặt anh-b.png làm ảnh bìa' })
    fireEvent.click(screen.getByRole('button', { name: 'Xanh dương' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Máy chủ cần cập nhật cơ sở dữ liệu để lưu màu bìa.')
    expect(useAttachmentStore.getState().cards.card.needsRefresh).toBe(false)
    fireEvent.click(alternativeImage)
    await waitFor(() => expect(alternativeImage.getAttribute('aria-pressed')).toBe('true'))
  })
  it('opens an image-only picker, changes and removes the shared cover without opening the file section', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    await screen.findByRole('dialog', { name: 'Ảnh bìa' })
    const current = await screen.findByRole('button', { name: 'Đặt anh-a.png làm ảnh bìa' })
    expect(current.getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('button', { name: /Đặt tai-lieu/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Chọn file' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Đặt anh-b.png làm ảnh bìa' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Đặt anh-b.png làm ảnh bìa' }).getAttribute('aria-pressed')).toBe('true'))
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].coverAttachment?.id).toBe('b')
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ ảnh bìa' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Gỡ ảnh bìa' })).toBeNull())
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].coverAttachment).toBeNull()
    expect(snapshot.attachments).toHaveLength(3)
  })
  it('Escape closes only the picker and returns focus to its sidebar trigger', async () => {
    const { onClose } = mount()
    const trigger = screen.getByRole('button', { name: 'Ảnh bìa' })
    fireEvent.click(trigger)
    await screen.findByRole('button', { name: 'Đặt anh-b.png làm ảnh bìa' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Ảnh bìa' })).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(onClose).not.toHaveBeenCalled()
  })
  it('opens the native file picker once for attachments, without replaying it on later cover opens', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm' }))
    await screen.findByText('tai-lieu.pdf')
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Chọn tệp' }))
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    await screen.findByRole('button', { name: 'Đặt anh-b.png làm ảnh bìa' })
    expect(click).toHaveBeenCalledTimes(1)
  })
  it('cancelling the file chooser does not bubble a cancel event into the card dialog', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const { onClose } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm' }))
    const input = await screen.findByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)')
    fireEvent(input, new Event('cancel', { bubbles: true }))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Chi tiết thẻ: Thẻ mẫu' })).toBeTruthy()
  })
  it('offers attachment upload when only PDFs exist and changes from picker to file section', async () => {
    snapshot = { cardId: 'card', attachments: [pdf], coverAttachment: null }
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    await screen.findByText('Chưa có ảnh đính kèm.')
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm ảnh' }))
    await screen.findByLabelText('Chọn hoặc kéo thả một ảnh (tối đa 10MB)')
    expect(screen.queryByRole('dialog', { name: 'Ảnh bìa' })).toBeNull()
  })
  it('allows Observer to inspect the cover but not choose, remove or launch uploads', async () => {
    useBoardStore.setState({ boards: [{ ...initial(), role: 'Observer' }] })
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    const choice = await screen.findByRole('button', { name: 'Đặt anh-b.png làm ảnh bìa' })
    expect((choice as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Gỡ ảnh bìa' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(choice)
    expect(api.setCover).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm' }))
    await screen.findByText('tai-lieu.pdf')
    expect(click).not.toHaveBeenCalled()
  })
  it('restricts the cover upload path to images, including drop, while ordinary attachments still accept PDFs', async () => {
    snapshot = { cardId: 'card', attachments: [pdf], coverAttachment: null }
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    await screen.findByText('Chưa có ảnh đính kèm.')
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm ảnh' }))
    const input = await screen.findByLabelText('Chọn hoặc kéo thả một ảnh (tối đa 10MB)') as HTMLInputElement
    expect(input.accept).toBe('image/png,image/jpeg')
    const document = new File(['pdf'], 'tai-lieu.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [document] } })
    expect(screen.getByRole('alert').textContent).toContain('Ảnh bìa chỉ hỗ trợ file PNG hoặc JPEG.')
    fireEvent.drop(input.closest('.attachment-content')!, { dataTransfer: { files: [document] } })
    expect(api.upload).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm' }))
    const generalInput = await screen.findByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)') as HTMLInputElement
    expect(generalInput.accept).toContain('application/pdf')
    api.upload.mockResolvedValue(pdf)
    fireEvent.change(generalInput, { target: { files: [document] } })
    await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
  })
  it('retries failed picker loading using GET only', async () => {
    api.list.mockRejectedValueOnce(new ApiError('Unavailable', 503))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    await screen.findAllByRole('alert')
    fireEvent.click(screen.getAllByRole('button', { name: 'Thử lại' })[0])
    await screen.findByRole('button', { name: 'Đặt anh-b.png làm ảnh bìa' })
    expect(api.list).toHaveBeenCalledTimes(2)
    expect(api.setCover).not.toHaveBeenCalled()
    expect(api.upload).not.toHaveBeenCalled()
  })
  it('closing the picker keeps an upload owned by the still-open file section alive', async () => {
    let finish!: (file: Attachment) => void
    api.upload.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm' }))
    await screen.findByText('tai-lieu.pdf')
    fireEvent.change(screen.getByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)'), {
      target: { files: [new File(['png'], 'moi.png', { type: 'image/png' })] },
    })
    await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
    const signal = api.upload.mock.calls[0][2]
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh bìa' }))
    await screen.findByRole('dialog', { name: 'Ảnh bìa' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(signal.aborted).toBe(false)
    const uploaded = { ...second, id: 'new', filename: 'moi.png' }
    await act(async () => { snapshot = { ...snapshot, attachments: [...snapshot.attachments, uploaded] }; finish(uploaded) })
    await screen.findByText('moi.png')
    expect(signal.aborted).toBe(false)
  })
})
