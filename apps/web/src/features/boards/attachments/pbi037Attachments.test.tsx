// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as mode from '../../../dataMode'
import * as api from '../../../api'
import { CardAttachments } from './CardAttachments'
import { CardCover } from './CardCover'
import { realAttachmentAdapter } from './attachmentApi'
import { useAttachmentStore } from './attachmentStore'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { Attachment } from './attachment'
import type { Board } from '../types/board.types'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const payload = '<img src=x onerror="globalThis.__pbi037=1"> & ảnh.png'
const card = { id: id(2), title: payload }
const file: Attachment = { id: id(3), cardId: card.id, filename: payload, sizeBytes: 20, mimeType: 'image/png',
  uploadedBy: { id: id(4), name: '<svg onload="globalThis.__pbi037=1">' }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: false }
const board = (): Board => ({ id: id(1), name: 'Synthetic', workspaceId: id(5), role: 'Member',
  lists: [{ id: id(6), title: 'Synthetic', cards: [card] }] })
beforeEach(() => {
  vi.spyOn(mode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ user: { id: id(4), name: 'Synthetic', email: 'synthetic@example.test' }, isAuthenticated: true, token: 'synthetic-037' })
  useBoardStore.setState({ boards: [board()], currentBoardId: id(1) })
  useArchiveStore.setState({ boards: {} })
  useAttachmentStore.setState({ cards: {} })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it.each(['javascript:globalThis.__pbi037=1', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>1</script>',
  'https://synthetic:synthetic@example.test/file', 'https://synthetic@example.test/file', 'not a URL', '//example.test/file'])(
  'rejects attachment URL %s at the real HTTP adapter boundary', async url => {
    vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: { url, expiresIn: 300 } })
    await expect(realAttachmentAdapter.url(card.id, file.id, true, new AbortController().signal)).rejects.toMatchObject({ status: 502 })
  },
)
it.each(['http://127.0.0.1/file', 'HTTPS://example.test/file'])('preserves safe HTTP(S) attachment URL %s', async url => {
  vi.spyOn(api, 'apiRequest').mockResolvedValue({ data: { url, expiresIn: 300 } })
  expect((await realAttachmentAdapter.url(card.id, file.id, true, new AbortController().signal)).url).toBe(url)
})

it('keeps HTML-like filenames literal in list, menu, confirmation, image alt, cover and download', async () => {
  vi.spyOn(api, 'apiRequest').mockImplementation(async path => path.includes('/url?')
    ? { data: { url: 'https://example.test/synthetic.png', expiresIn: 300 } }
    : { data: { attachments: [file], coverAttachment: null } })
  const clicks: HTMLAnchorElement[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this) })
  const view = render(<><CardAttachments board={board()} card={card} onSaved={() => {}} />
    <CardCover boardId={id(1)} card={{ ...card, coverAttachment: { ...file, isCover: true } }} /></>)
  await screen.findByText(payload)
  await screen.findByAltText(`Xem trước ${payload}`)
  await screen.findByAltText(`Ảnh bìa: ${payload}`)
  fireEvent.click(screen.getByRole('button', { name: `Tùy chọn cho ${payload}` }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Tải xuống' }))
  await waitFor(() => expect(clicks).toHaveLength(1))
  expect(clicks[0].download).toBe(payload)
  expect(clicks[0].href).toBe('https://example.test/synthetic.png')
  fireEvent.click(screen.getByRole('button', { name: `Tùy chọn cho ${payload}` }))
  fireEvent.click(screen.getByRole('menuitem', { name: `Xóa ${payload}` }))
  expect(screen.getByRole('group', { name: `Xác nhận xóa ${payload}` })).toBeTruthy()
  expect(view.container.querySelector('script, svg[onload], img[onerror], iframe')).toBeNull()
})

it('closes a delete confirmation and never resurrects it after permission restore', async () => {
  vi.spyOn(api, 'apiRequest').mockImplementation(async path => path.includes('/url?')
    ? { data: { url: 'https://example.test/synthetic.png', expiresIn: 300 } }
    : { data: { attachments: [file], coverAttachment: null } })
  render(<CardAttachments board={board()} card={card} onSaved={() => {}} />)
  await screen.findByText(payload)
  fireEvent.click(screen.getByRole('button', { name: `Tùy chọn cho ${payload}` }))
  fireEvent.click(screen.getByRole('menuitem', { name: `Xóa ${payload}` }))
  await act(async () => useBoardStore.setState({ boards: [{ ...board(), role: 'Observer' }] }))
  expect(screen.queryByRole('button', { name: 'Xác nhận xóa' })).toBeNull()
  await act(async () => useBoardStore.setState({ boards: [board()] }))
  expect(screen.queryByRole('button', { name: 'Xác nhận xóa' })).toBeNull()
})

it('does not apply a pending store mutation after role loss without a mounted UI', async () => {
  let finish!: (value: unknown) => void
  const request = vi.spyOn(api, 'apiRequest').mockImplementation(async (_path, init) => {
    if (init?.method === 'PUT') return new Promise(resolve => { finish = resolve })
    return { data: { attachments: [file], coverAttachment: null } }
  })
  await useAttachmentStore.getState().load(id(1), card.id)
  const pending = useAttachmentStore.getState().mutate(id(1), card.id, { kind: 'cover', attachmentId: file.id })
  useBoardStore.setState({ boards: [{ ...board(), role: 'Observer' }] })
  finish({ data: { coverAttachment: { ...file, isCover: true } } })
  expect(await pending).toBe(false)
  expect(useBoardStore.getState().boards[0].lists[0].cards[0].coverAttachment).not.toBeTruthy()
  expect(request).toHaveBeenCalledTimes(2)
})

it('denies the upload UI when the open modal context has no role, even if the store still has an old Member role', async () => {
  vi.spyOn(api, 'apiRequest').mockImplementation(async path => path.includes('/url?')
    ? { data: { url: 'https://example.test/synthetic.png', expiresIn: 300 } }
    : { data: { attachments: [file], coverAttachment: null } })
  render(<CardAttachments board={{ ...board(), role: undefined }} card={card} onSaved={() => {}} />)
  await screen.findByText(payload)
  expect(screen.queryByLabelText('Chọn hoặc kéo thả một file (tối đa 10MB)')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Thêm' })).toBeNull()
})
