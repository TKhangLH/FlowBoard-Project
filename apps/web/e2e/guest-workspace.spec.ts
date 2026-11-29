import { expect, test } from '@playwright/test'

test('guest workspace shows assigned roles and opens the intended board', async ({ page }) => {
  const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Khách thử nghiệm',
    email: 'guest@example.invalid', isEmailVerified: true }
  const boards = [
    { id: '00000000-0000-4000-8000-000000000002', name: 'Sprint thử nghiệm', role: 'Member' },
    { id: '00000000-0000-4000-8000-000000000003', name: 'Bảng thiết kế', role: 'Observer' },
    { id: '00000000-0000-4000-8000-000000000004', name: 'Bảng nội dung', role: 'Admin' },
  ]
  await page.addInitScript(user => {
    localStorage.setItem('flowboard-auth-storage-v2', JSON.stringify({ version: 0,
      state: { user, token: 'synthetic-guest', isAuthenticated: true } }))
  }, user)
  await page.routeWebSocket('**/ws?**', () => {})
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const respond = (data: unknown) => route.fulfill({ json: { data } })
    if (path === '/api/workspaces') return respond({ memberWorkspaces: [], guestWorkspaces: [
      { id: 'demo', name: 'FlowBoard Demo', boards: [boards[0]] },
      { id: 'team', name: 'Workspace nhóm', boards: boards.slice(1) },
    ] })
    if (path.endsWith('/unread-count')) return respond({ unreadCount: 0 })
    const board = boards.find(item => path === `/api/boards/${item.id}`)
    if (board) return respond({ id: board.id, name: board.name })
    if (path.endsWith('/assignable-members')) {
      const boardId = path.split('/')[3]
      return respond([{ id: user.id, fullName: user.name, email: user.email,
        role: boards.find(item => item.id === boardId)?.role }])
    }
    if (path.endsWith('/cards')) return respond({ cards: [], lists: [], nextOffset: null })
    if (path.endsWith('/archived')) return respond({ cards: [], lists: [] })
    return respond([])
  })

  await page.goto('/')
  const guests = page.getByRole('region', { name: 'Không gian làm việc của khách' })
  const card = guests.getByRole('button', { name: 'FlowBoard Demo Member', exact: true })
  await expect(card).toBeVisible()
  await expect(guests.getByText(boards[0].name)).toHaveCount(0)
  const bounds = (await card.boundingBox())!
  await card.click({ position: { x: bounds.width - 12, y: bounds.height - 12 } })
  await expect(page.getByRole('heading', { name: boards[0].name })).toBeVisible()

  await page.goBack()
  const team = guests.getByRole('button', { name: 'Workspace nhóm Admin Observer', exact: true })
  await team.focus()
  await team.press('Enter')
  const picker = page.getByRole('dialog', { name: 'Workspace nhóm' })
  await expect(picker.getByRole('button', { name: 'Bảng thiết kế Observer', exact: true })).toBeVisible()
  await picker.getByRole('button', { name: 'Bảng nội dung Admin', exact: true }).click()
  await expect(page.getByRole('heading', { name: boards[2].name })).toBeVisible()
})
