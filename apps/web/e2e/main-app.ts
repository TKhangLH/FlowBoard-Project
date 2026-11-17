import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createFractionalCardKeyAllocator } from '../../api/src/cards/card.allocator'
import { cardMoveBodySchema } from '../../api/src/cards/card.schema'

export const listIds = {
  todo: '11111111-1111-4111-8111-111111111111',
  doing: '22222222-2222-4222-8222-222222222222',
  empty: '33333333-3333-4333-8333-333333333333',
}
export const cardTitles = { alpha: 'Thiết kế giao diện Đăng nhập', beta: 'Viết API Đăng ký', gamma: 'Gamma', delta: 'Delta' }
export const cardIds = { alpha: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', beta: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  gamma: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', delta: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }

/** Synthetic API metadata + existing cache shape; always exercise the real / entry. */
export async function setupMainApp(page: Page) {
  const cachedBoard = { id: 'synthetic-board', workspaceId: 'synthetic-workspace', name: 'Dự án FlowBoard', role: 'Admin',
    lists: [{ id: listIds.todo, title: 'Cần làm', cards: [{ id: cardIds.alpha, title: cardTitles.alpha, position: 'aA' }, { id: cardIds.beta, title: cardTitles.beta, position: 'aK' }, { id: cardIds.gamma, title: cardTitles.gamma, position: 'aU' }] },
      { id: listIds.doing, title: 'Doing', cards: [{ id: cardIds.delta, title: cardTitles.delta, position: 'aA' }] }, { id: listIds.empty, title: 'Đang thực hiện', cards: [] }] }
  const allocator = createFractionalCardKeyAllocator()
  await page.addInitScript(board => {
    // No real credentials, access token, or environment files are used.
    localStorage.setItem('flowboard-auth-storage-v2', JSON.stringify({ version: 0, state: {
      user: { id: 'synthetic-actor', name: 'Synthetic Actor' }, token: null, isAuthenticated: true,
    } }))
    if (!localStorage.getItem('flowboard-boards-storage-api')) localStorage.setItem('flowboard-boards-storage-api', JSON.stringify({ version: 0, state: { boards: [board] } }))
  }, cachedBoard)
  const network = { role: 'Member' as string | null, writes: [] as string[], unexpected: [] as string[],
    async open(role: string | null = 'Member') {
      network.role = role
      // Explicit fixture resets start each role scenario with the same Cards.
      // addInitScript only seeds an empty cache, so an actual F5 retains writes.
      if (page.url().startsWith('http://127.0.0.1:4178')) await page.evaluate(board => {
        localStorage.setItem('flowboard-boards-storage-api', JSON.stringify({ version: 0, state: { boards: [board] } }))
      }, cachedBoard)
      await page.goto('/')
      const metadataLoaded = page.waitForResponse(response => new URL(response.url()).pathname === `/api/workspaces/${cachedBoard.workspaceId}/boards`)
      await page.getByRole('heading', { name: 'Synthetic Workspace', exact: true }).click()
      await metadataLoaded
      const boardButton = page.getByRole('button', { name: /Dự án FlowBoard.*Xem bảng/ })
      if (role === 'Admin' || role === 'Member' || role === 'Observer') await expect(boardButton).toContainText(role)
      else await expect(boardButton).not.toContainText('Admin')
      const catalogLoaded = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${cachedBoard.id}/cards`)
      const archivedLoaded = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${cachedBoard.id}/archived`)
      await boardButton.click()
      await Promise.all([catalogLoaded, archivedLoaded])
      await expect(page.getByRole('heading', { name: 'Dự án FlowBoard', exact: true })).toBeVisible()
      expect(new URL(page.url()).search).toBe('')
      if (role === 'Member' || role === 'Admin') {
        await expect(page.getByRole('listitem', { name: `Di chuyển thẻ ${cardTitles.alpha}` })).toBeVisible()
      }
    } }
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    if (method !== 'GET') network.writes.push(`${method} ${path}`)
    if (method === 'GET' && path === '/api/workspaces') {
      return route.fulfill({ json: { data: [{ id: cachedBoard.workspaceId, name: 'Synthetic Workspace', slug: 'synthetic',
        description: '', ownerId: 'synthetic-actor', role: 'MEMBER', memberCount: 1, createdAt: '2026-11-02T00:00:00.000Z' }] } })
    }
    if (method === 'GET' && path === `/api/workspaces/${cachedBoard.workspaceId}/boards`) {
      // Metadata only, matching the existing read contract. Lists/Cards come from
      // the synthetic cache because no backend child-read endpoint exists yet.
      return route.fulfill({ json: { data: [{ id: cachedBoard.id, workspaceId: cachedBoard.workspaceId,
        name: cachedBoard.name, description: '', createdAt: '2026-11-02T00:00:00.000Z',
        ...(network.role === null ? {} : { role: network.role }) }] } })
    }
    // Main refreshes the active/archived catalog on entry. Finish these reads
    // before draft tests start measuring requests or cache changes.
    if (method === 'GET' && path === `/api/boards/${cachedBoard.id}/archived`) {
      return route.fulfill({ json: { data: { cards: [], lists: [] } } })
    }
    if (method === 'GET' && path === `/api/boards/${cachedBoard.id}/cards`) {
      return route.fulfill({ json: { data: {
        cards: cachedBoard.lists.flatMap(list => list.cards.map(card => ({ ...card,
          listId: list.id, listTitle: list.title, dueDate: null, assignees: [], labels: [],
        }))),
        lists: cachedBoard.lists.map((list, index) => ({ id: list.id, title: list.title, position: index })),
        nextOffset: null,
      } } })
    }
    if (method === 'POST' && path === `/api/boards/${cachedBoard.id}/lists/${listIds.todo}/cards`) {
      const { title } = request.postDataJSON() as { title: string }
      return route.fulfill({ status: 201, json: { data: { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', listId: listIds.todo,
        title, position: 'a0', createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' } } })
    }
    if (method === 'PATCH' && path === `/api/boards/${cachedBoard.id}/lists/${listIds.todo}`) {
      const { title } = request.postDataJSON() as { title: string }
      return route.fulfill({ json: { data: { id: listIds.todo, boardId: cachedBoard.id, title } } })
    }
    const move = /^\/api\/cards\/([^/]+)\/move$/.exec(path)
    if (method === 'PATCH' && move) {
      const body = cardMoveBodySchema.parse(request.postDataJSON())
      const card = cachedBoard.lists.flatMap(list => list.cards).find(card => card.id === move[1])
      expect(card).toBeDefined()
      const targetListId = body.targetListId ?? body.listId!
      expect(Object.values(listIds)).toContain(targetListId)
      expect(typeof body.position).toBe('string')
      expect(allocator.isValid(body.position)).toBe(true)
      const position = body.position!
      const now = '2026-11-05T10:00:00.000Z'
      return route.fulfill({ json: { data: { id: move[1], listId: targetListId, title: card!.title,
        position, dueDate: null, createdAt: now, updatedAt: now } } })
    }
    if (method === 'GET' && /^\/api\/cards\/[^/]+\/activities$/.test(path)) {
      return route.fulfill({ json: { data: [] } })
    }
    if (method === 'GET' && /^\/api\/cards\/[^/]+\/comments$/.test(path)) {
      return route.fulfill({ json: { data: [] } })
    }
    if (method === 'GET' && /^\/api\/cards\/[^/]+\/checklists$/.test(path)) {
      return route.fulfill({ json: { data: { checklists: [] } } })
    }
    // All other requests are unexpected. No real API/database is contacted.
    network.unexpected.push(`${method} ${path}`)
    return route.abort()
  })
  await network.open()
  return network
}
