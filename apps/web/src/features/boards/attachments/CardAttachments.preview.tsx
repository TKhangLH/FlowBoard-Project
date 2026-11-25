// Standalone, synthetic eight-state gallery. Run on a separate preview origin;
// never mount this module in the application or connect it to a real backend.
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import '../../../index.css'
import { CardAttachments } from './CardAttachments'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { initialAttachmentState, useAttachmentStore } from './attachmentStore'
import type { Attachment } from './attachment'
import './CardAttachments.preview.css'

const states = ['default', 'hover', 'focus', 'active', 'disabled', 'loading', 'error', 'success'] as const
const initialDark = new URLSearchParams(location.search).get('theme') === 'dark'
document.documentElement.classList.toggle('light', !initialDark)
const labels = ['Mặc định / trống', 'Hover', 'Focus bàn phím', 'Đang nhấn', 'Vô hiệu hóa khi đang xử lý', 'Đang tải dữ liệu', 'Lỗi và thử lại', 'Thành công / ảnh bìa']
const boardId = '04600000-0000-4000-8000-000000000001'
const cards = states.map((state, index) => ({ id: `04600000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`, title: state }))
useAuthStore.setState({ user: { id: boardId, name: 'Người dùng mẫu', email: 'preview@example.invalid' }, token: 'synthetic-preview-only', isAuthenticated: true })
const board = { id: boardId, name: 'Preview tổng hợp', workspaceId: boardId, role: 'Member' as const,
  lists: [{ id: boardId, title: 'Đang làm', cards }] }
useBoardStore.setState({ boards: [board] })
useAttachmentStore.setState({
  // Explicit static preview adapter: no uploads, mutations or backend requests.
  load: async () => true,
  mutate: async () => false,
  cards: Object.fromEntries(cards.map((card, index) => {
    const image: Attachment = { id: `04600000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
      cardId: card.id, filename: 'thiet-ke-giao-dien.png', sizeBytes: 126720, mimeType: 'image/png',
      uploadedBy: { id: null, name: 'Người dùng mẫu' }, createdAt: '2026-11-25T02:30:00.000Z', isImage: true, isCover: index === 7 }
    const pdf: Attachment = { ...image, id: `04600000-0000-4000-8000-${String(index + 200).padStart(12, '0')}`,
      filename: 'yeu-cau-san-pham.pdf', mimeType: 'application/pdf', sizeBytes: 412672, isImage: false, isCover: false }
    return [card.id, { ...initialAttachmentState,
      ...(index !== 5 ? { data: { cardId: card.id, attachments: index === 0 ? [] : [image, pdf], coverAttachment: index === 7 ? image : null } } : {}),
      pending: index === 4, loading: index === 5,
      error: index === 6 ? 'Không thể tải đính kèm. Vui lòng thử lại.' : '', needsRefresh: index === 6,
    }]
  })),
})
window.fetch = async input => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href)
  if (/\/attachments\/[^/]+\/url$/.test(url.pathname)) return new Response(JSON.stringify({ data: {
    url: new URL('/src/features/boards/attachments/CardAttachments.preview.svg', location.origin).href, expiresIn: 300,
  } }), { headers: { 'Content-Type': 'application/json' } })
  return new Response(JSON.stringify({ error: { code: 'PREVIEW_ONLY', message: 'Preview không kết nối backend.' } }), { status: 503 })
}
export function Panel({ index }: { index: number }) {
  const [open, setOpen] = useState(true)
  return <section className={`preview-state preview-state--${states[index]}`}>
    <h2>{labels[index]}</h2>
    <CardAttachments board={board} card={cards[index]} onSaved={() => {}} open={open} onOpenChange={setOpen} />
  </section>
}
export function Preview() {
  const [dark, setDark] = useState(initialDark)
  return <main className="attachment-preview">
    <header className="attachment-preview__header">
      <div><h1>Đính kèm thẻ</h1><p>Preview tám trạng thái với dữ liệu tổng hợp. Không kết nối backend.</p></div>
      <button type="button" onClick={() => { document.documentElement.classList.toggle('light', dark); setDark(!dark) }}>{dark ? 'Giao diện sáng' : 'Giao diện tối'}</button>
    </header>
    {states.map((state, index) => <Panel key={state} index={index} />)}
  </main>
}
createRoot(document.getElementById('root')!).render(<Preview />)
