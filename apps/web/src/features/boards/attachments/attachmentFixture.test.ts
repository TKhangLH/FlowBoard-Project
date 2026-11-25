// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../../dataMode', () => ({ isMockMode: () => true }))
import { mockAttachmentAdapter, readMockBoardCovers } from './attachmentFixture'
import { useBoardStore } from '../stores/useBoardStore'
import { useArchiveStore } from '../archive/archiveStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { Attachment } from './attachment'

beforeEach(() => {
  useAuthStore.setState({ user: { id: crypto.randomUUID(), name: 'Demo', email: 'demo@example.invalid' } })
  useArchiveStore.setState({ boards: {} })
  useBoardStore.setState({ boards: [{ id: 'mock', name: 'Demo', workspaceId: 'demo', role: 'Member', lists: [{ id: 'todo', title: 'To do', cards: [{ id: 'card', title: 'Design' }] }] }] })
})
describe('explicit mock attachment fixture', () => {
  it('keeps cover metadata and image bytes out of the Board cache so a large cover cannot exhaust localStorage', () => {
    const coverAttachment: Attachment = { id: 'image', cardId: 'card', filename: 'design.png', mimeType: 'image/png', sizeBytes: 3,
      uploadedBy: { id: null, name: 'Demo' }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: true }
    useBoardStore.setState(state => ({ boards: state.boards.map(board => ({ ...board,
      lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => ({ ...card, coverAttachment })) })),
    })) }))
    const cached = JSON.parse(localStorage.getItem('flowboard-boards-storage')!).state
    expect(cached.boards[0].lists[0].cards[0].coverAttachment).toBeUndefined()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].coverAttachment).toEqual(coverAttachment)
    expect(JSON.stringify(cached)).not.toContain('data:image')
  })
  it('retains bytes and cover metadata on subsequent reads and removes cover atomically with the file', async () => {
    const signal = new AbortController().signal
    const uploaded = await mockAttachmentAdapter.upload('card', new File(['png'], 'design.png', { type: 'image/png' }), signal, () => {})
    const id = uploaded.id
    expect(uploaded).toMatchObject({ filename: 'design.png', sizeBytes: 3, isImage: true, isCover: false })
    await mockAttachmentAdapter.setCover('card', id, signal)
    const data = await mockAttachmentAdapter.list('card', signal)
    expect(data.coverAttachment?.id).toBe(id)
    expect((await readMockBoardCovers(['card'])).get('card')).toEqual(data.coverAttachment)
    expect(await mockAttachmentAdapter.url('card', id, false, signal)).toEqual({ url: 'data:image/png;base64,cG5n', expiresIn: 300 })
    expect(await mockAttachmentAdapter.url('card', id, true, signal)).toEqual({ url: 'data:image/png;base64,cG5n', expiresIn: 300 })
    // Clearing cover preserves attachment bytes; deleting a selected cover removes both.
    expect(await mockAttachmentAdapter.setCover('card', null, signal)).toBeNull()
    expect((await mockAttachmentAdapter.list('card', signal)).attachments).toHaveLength(1)
    await mockAttachmentAdapter.setCover('card', id, signal)
    await mockAttachmentAdapter.delete('card', id, signal)
    expect(await mockAttachmentAdapter.list('card', signal)).toEqual({ cardId: 'card', attachments: [], coverAttachment: null })
    expect((await readMockBoardCovers(['card'])).get('card')).toBeNull()
    await expect(mockAttachmentAdapter.url('card', id, true, signal)).rejects.toMatchObject({ status: 404 })
  })
  it('refuses non-image cover selection and Observer mutation', async () => {
    const signal = new AbortController().signal
    const data = await mockAttachmentAdapter.upload('card', new File(['pdf'], 'design.pdf', { type: 'application/pdf' }), signal, () => {})
    await expect(mockAttachmentAdapter.setCover('card', data.id, signal)).rejects.toThrow('Chỉ có thể đặt ảnh')
    useBoardStore.setState({ boards: useBoardStore.getState().boards.map(board => ({ ...board, role: 'Observer' })) })
    await expect(mockAttachmentAdapter.delete('card', data.id, signal)).rejects.toMatchObject({ status: 403 })
  })
})
