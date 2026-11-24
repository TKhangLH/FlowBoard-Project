// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { mockAttachmentAdapter, readMockBoardCovers } from './attachmentFixture'
import { useBoardStore } from '../stores/useBoardStore'
import { useAuthStore } from '../../auth/stores/useAuthStore'

beforeEach(() => {
  useAuthStore.setState({ user: { id: crypto.randomUUID(), name: 'Demo', email: 'demo@example.invalid' } })
  useBoardStore.setState({ boards: [{ id: 'mock', name: 'Demo', workspaceId: 'demo', role: 'Member', lists: [{ id: 'todo', title: 'To do', cards: [{ id: 'card', title: 'Design' }] }] }] })
})
describe('explicit mock attachment fixture', () => {
  it('keeps image bytes out of the Board cache so a large cover cannot exhaust localStorage', () => {
    useBoardStore.setState(state => ({ boards: state.boards.map(board => ({ ...board,
      lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => ({ ...card,
        cover: { attachmentId: 'image', url: 'data:image/png;base64,cG5n', expiresAt: null },
      })) })),
    })) }))
    const cached = JSON.parse(localStorage.getItem('flowboard-boards-storage')!).state
    expect(cached.boards[0].lists[0].cards[0].cover).toBeUndefined()
    expect(useBoardStore.getState().boards[0].lists[0].cards[0].cover?.attachmentId).toBe('image')
  })
  it('retains attachment bytes and cover on subsequent reads and removes cover atomically with the file', async () => {
    const signal = new AbortController().signal
    const uploaded = await mockAttachmentAdapter.upload('card', new File(['png'], 'design.png', { type: 'image/png' }), signal, () => {})
    const id = uploaded.attachments[0].id
    await mockAttachmentAdapter.setCover('card', id, signal)
    const data = await mockAttachmentAdapter.list('card', signal)
    expect(data.cover?.attachmentId).toBe(id)
    expect((await readMockBoardCovers(['card'])).get('card')?.url).toBe(data.cover?.url)
    expect(await mockAttachmentAdapter.download('card', id, signal)).toBe('data:image/png;base64,cG5n')
    const result = await mockAttachmentAdapter.delete('card', id, signal)
    expect(result).toEqual({ cardId: 'card', attachments: [], cover: null })
    expect((await mockAttachmentAdapter.list('card', signal)).cover).toBeNull()
  })
  it('refuses non-image cover selection and Observer mutation', async () => {
    const signal = new AbortController().signal
    const data = await mockAttachmentAdapter.upload('card', new File(['pdf'], 'design.pdf', { type: 'application/pdf' }), signal, () => {})
    await expect(mockAttachmentAdapter.setCover('card', data.attachments[0].id, signal)).rejects.toThrow('Chỉ ảnh')
    useBoardStore.setState({ boards: useBoardStore.getState().boards.map(board => ({ ...board, role: 'Observer' })) })
    await expect(mockAttachmentAdapter.delete('card', data.attachments[0].id, signal)).rejects.toMatchObject({ status: 403 })
  })
})
