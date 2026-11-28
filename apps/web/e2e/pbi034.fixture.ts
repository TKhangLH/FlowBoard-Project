import { expect } from '@playwright/test'
import type { Page, WebSocketRoute } from '@playwright/test'
import { cardIds, cardTitles, listIds } from './main-app'

export async function releaseFixture(page: Page, theme: string) {
  const lists = [{ id: listIds.todo, title: 'Cần làm', position: 0 },
    { id: listIds.doing, title: 'Doing', position: 1 }, { id: listIds.empty, title: 'Empty', position: 2 }]
  const stamp = '2026-11-28T00:00:00.000Z'
  const cards = [{ id: cardIds.alpha, title: cardTitles.alpha, listId: listIds.todo, listTitle: 'Cần làm',
    position: 'a0', dueDate: null as string | null, assignees: [], labels: [], archived: false }]
  const board = { id: 'synthetic-board', workspaceId: 'synthetic-workspace', name: 'Release fixture', role: 'Member',
    lists: lists.map(list => ({ ...list, cards: cards.filter(card => card.listId === list.id) })) }
  const fixture = { role: 'Member', account: 'A', notificationFailure: false, writes: [] as string[],
    unexpected: [] as string[], sockets: [] as WebSocketRoute[], joins: [] as string[], socketFrames: [] as string[][], refreshes: 0,
    activities: [] as object[], cards }
  await page.addInitScript(({ board, theme }) => {
    localStorage.setItem('fb-theme', theme)
    // Reload preserves writes, and logout/login must not be reseeded.
    if (!sessionStorage.getItem('pbi034-seeded')) {
      sessionStorage.setItem('pbi034-seeded', 'yes')
      localStorage.setItem('flowboard-auth-storage-v2', JSON.stringify({ version: 0, state: {
        user: { id: 'A', email: 'A@example.invalid', name: 'Synthetic A', isEmailVerified: true },
        token: 'synthetic-A', isAuthenticated: true,
      } }))
      localStorage.setItem('flowboard-boards-storage-api', JSON.stringify({ version: 0, state: { boards: [board] } }))
    }
  }, { board, theme })
  await page.routeWebSocket('**/ws?**', socket => {
    fixture.sockets.push(socket)
    const frames: string[] = []
    fixture.socketFrames.push(frames)
    socket.onMessage(message => { fixture.joins.push(String(message)); frames.push(String(message)) })
  })
  await page.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    // Vite module URLs also contain /features/.../api/; those are source assets.
    if (!path.startsWith('/api/')) return route.continue()
    const method = request.method()
    const respond = (data: unknown) => route.fulfill({ json: { data } })
    if (method !== 'GET') fixture.writes.push(`${method} ${path}`)
    if (path === '/api/auth/refresh') { fixture.refreshes++; return respond({ accessToken: `synthetic-rotated-${fixture.account}` }) }
    if (path === '/api/auth/logout') return respond(null)
    if (path === '/api/auth/login') {
      expect(request.postDataJSON()).toEqual({ email: 'B@example.invalid', password: 'Synthetic-Only34!' })
      fixture.account = 'B'
      return respond({ user: { id: 'B', name: 'Synthetic B', email: 'B@example.invalid', isEmailVerified: true }, accessToken: 'synthetic-B' })
    }
    if (path.startsWith('/api/notifications')) {
      if (fixture.notificationFailure) return route.fulfill({ status: 503, json: { message: 'Synthetic B outage' } })
      if (path.endsWith('/unread-count')) return respond({ unreadCount: fixture.account === 'A' ? 1 : 0 })
      return respond({ items: fixture.account === 'A' ? [{ id: 'fixture-notification-A', userId: 'A', actorUserId: null,
        type: 'card_assigned', title: 'Private fixture A', message: 'Only account A', boardId: board.id,
        cardId: cardIds.alpha, commentId: null, isRead: false, readAt: null, createdAt: stamp }] : [],
        total: fixture.account === 'A' ? 1 : 0, unreadCount: fixture.account === 'A' ? 1 : 0,
        limit: 20, offset: 0, hasMore: false })
    }
    if (path === '/api/workspaces') return respond({ memberWorkspaces: [{ id: board.workspaceId, name: 'Synthetic Workspace', slug: 'synthetic',
      description: '', ownerId: 'A', role: 'MEMBER', memberCount: 1, createdAt: stamp }], guestWorkspaces: [] })
    if (path === `/api/workspaces/${board.workspaceId}/boards`) return respond([{ ...board, role: fixture.role, createdAt: stamp }])
    if (path === `/api/boards/${board.id}/archived`) return respond({ cards: cards.filter(card => card.archived), lists: [] })
    if (path.endsWith('/table-view/preferences')) return respond({ hiddenColumns: [] })
    if (path.includes('/view-configs')) {
      if (method === 'GET') return respond([])
      const body = request.postDataJSON()
      return respond({ boardId: board.id, viewTypeId: path.split('/').at(-1), ...body, updatedAt: stamp })
    }
    if (path.endsWith('/labels') || path.endsWith('/members') || path.endsWith('/assignees')) return respond([])
    if (path === `/api/boards/${board.id}/cards`) {
      const noDue = url.searchParams.get('dueDateFilter') === 'no_due_date'
      return respond({ cards: cards.filter(card => !card.archived && (!noDue || !card.dueDate)), lists, nextOffset: null })
    }
    if (path === `/api/boards/${board.id}/lists/${listIds.todo}/cards` && method === 'POST') {
      const card = { ...cards[0], id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', title: request.postDataJSON().title }
      cards.push(card)
      return route.fulfill({ status: 201, json: { data: { ...card, createdAt: stamp, updatedAt: stamp } } })
    }
    const match = /^\/api\/cards\/([^/]+)(?:\/(.*))?$/.exec(path)
    if (match) {
      const [, id, action] = match
      const card = cards.find(card => card.id === id)
      if (method === 'GET' && action === 'attachments') return respond({ cardId: id, attachments: [], coverAttachment: null })
      if (method === 'GET' && action === 'checklists') return respond({ checklists: [] })
      if (method === 'GET' && action === 'comments') return respond([])
      if (method === 'GET' && action === 'activities') return respond(fixture.activities)
      if (method === 'PATCH' && card) {
        expect(fixture.role).not.toBe('Observer')
        const body = request.postDataJSON()
        if (action === 'move') {
          card.listId = body.targetListId ?? body.listId
          card.listTitle = lists.find(list => list.id === card.listId)!.title
          card.position = body.position
        } else if (action === 'archive' || action === 'restore') {
          card.archived = action === 'archive'
          return respond({ id, listId: card.listId, isArchived: card.archived })
        } else if (action === 'due-date') {
          card.dueDate = body.dueDate
          fixture.activities = [{ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', cardId: id, actorId: null,
            actorName: 'Synthetic A', type: 'CARD_DUE_DATE_UPDATED', content: 'Synthetic deadline saved', createdAt: stamp }]
        } else if (!action) card.title = body.title
        else throw new Error(`Unsupported fixture action: ${action}`)
        return respond({ ...card, createdAt: stamp, updatedAt: stamp })
      }
    }
    fixture.unexpected.push(`${method} ${path}`)
    return route.fulfill({ status: 501, json: { message: 'Unsupported synthetic endpoint' } })
  })
  return {
    state: fixture,
    async openBoard() {
      await page.goto('/')
      await page.getByRole('heading', { name: 'Synthetic Workspace', exact: true }).click()
      await page.getByRole('button', { name: /Release fixture.*Xem bảng/ }).click()
      await expect(page.getByRole('heading', { name: 'Release fixture', exact: true })).toBeVisible()
      await expect(page.locator(`[data-card-id="${cardIds.alpha}"]`)).toBeVisible()
    },
  }
}
