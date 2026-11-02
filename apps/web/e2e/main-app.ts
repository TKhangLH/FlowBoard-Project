import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export const listIds = {
  todo: '11111111-1111-4111-8111-111111111111',
  doing: '22222222-2222-4222-8222-222222222222',
  empty: '33333333-3333-4333-8333-333333333333',
}
export const cardTitles = { alpha: 'Thiết kế giao diện Đăng nhập', beta: 'Viết API Đăng ký', gamma: 'Gamma', delta: 'Delta' }

/** Synthetic API metadata + existing cache shape; always exercise the real / entry. */
export async function setupMainApp(page: Page) {
  const cachedBoard = { id: 'synthetic-board', workspaceId: 'synthetic-workspace', name: 'Dự án FlowBoard', role: 'Admin',
    lists: [{ id: listIds.todo, title: 'Cần làm', cards: [{ id: 'alpha', title: cardTitles.alpha }, { id: 'beta', title: cardTitles.beta }, { id: 'gamma', title: cardTitles.gamma }] },
      { id: listIds.doing, title: 'Doing', cards: [{ id: 'delta', title: cardTitles.delta }] }, { id: listIds.empty, title: 'Đang thực hiện', cards: [] }] }
  await page.addInitScript(board => {
    // No real credentials, access token, or environment files are used.
    localStorage.setItem('flowboard-auth-storage-v2', JSON.stringify({ version: 0, state: {
      user: { id: 'synthetic-actor', name: 'Synthetic Actor' }, token: null, isAuthenticated: true,
    } }))
    localStorage.setItem('flowboard-boards-storage-api', JSON.stringify({ version: 0, state: { boards: [board] } }))
  }, cachedBoard)
  const network = { role: 'Member' as string | null, writes: [] as string[], unexpected: [] as string[],
    async open(role: string | null = 'Member') {
      network.role = role
      await page.goto('/')
      const metadataLoaded = page.waitForResponse(response => new URL(response.url()).pathname === `/api/workspaces/${cachedBoard.workspaceId}/boards`)
      await page.getByRole('heading', { name: 'Synthetic Workspace', exact: true }).click()
      await metadataLoaded
      const boardButton = page.getByRole('button', { name: /Dự án FlowBoard.*Xem bảng/ })
      if (role === 'Admin' || role === 'Member' || role === 'Observer') await expect(boardButton).toContainText(role)
      else await expect(boardButton).not.toContainText('Admin')
      await boardButton.click()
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
    if (method === 'POST' && path === `/api/boards/${cachedBoard.id}/lists/${listIds.todo}/cards`) {
      const { title } = request.postDataJSON() as { title: string }
      return route.fulfill({ status: 201, json: { data: { id: 'synthetic-new-card', listId: listIds.todo,
        title, position: 'a0', createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' } } })
    }
    if (method === 'PATCH' && path === `/api/boards/${cachedBoard.id}/lists/${listIds.todo}`) {
      const { title } = request.postDataJSON() as { title: string }
      return route.fulfill({ json: { data: { id: listIds.todo, boardId: cachedBoard.id, title } } })
    }
    // No move endpoint is stubbed: an accidental write is an explicit test failure.
    network.unexpected.push(`${method} ${path}`)
    return route.abort()
  })
  await network.open()
  return network
}
