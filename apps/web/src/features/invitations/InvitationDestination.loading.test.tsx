// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InvitationDestination } from './InvitationDestination'
import { invitationApi } from './invitationApi'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { useBoardStore } from '../boards/stores/useBoardStore'

vi.mock('../../dataMode', () => ({ isMockMode: () => false }))
vi.mock('../../shared', () => ({ AppHeader: () => <header>Header</header> }))
vi.mock('../notifications', () => ({ NotificationBell: () => null }))
vi.mock('../workspaces/pages/WorkspacePage', () => ({ WorkspacePage: () => <h1>Workspace</h1> }))

describe('InvitationDestination loading UI', () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tester', email: 't@example.test' },
      token: 'synthetic',
      isAuthenticated: true,
    })
    useBoardStore.setState({ boards: [], currentBoardId: null })
    vi.spyOn(invitationApi, 'board').mockReturnValue(new Promise(() => {}))
    vi.spyOn(invitationApi, 'members').mockReturnValue(new Promise(() => {}))
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('hiển thị "Đang mở Board…" căn giữa màn hình với chữ to, đậm và cân đối', () => {
    render(
      <InvitationDestination
        scope={{ type: 'board', id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }}
        cardId={null}
      />,
    )

    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Đang mở Board…')
    expect(status.className).toContain('font-bold')
    expect(status.className).toContain('text-xl')
    const centerWrapper = status.closest('div.flex.items-center.justify-center')
    expect(centerWrapper).not.toBeNull()
  })
})
