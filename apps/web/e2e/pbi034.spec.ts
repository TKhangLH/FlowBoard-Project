import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { releaseFixture } from './pbi034.fixture'
import { cardIds, listIds } from './main-app'

async function snapshot(page: Page, name: string) {
  const dimensions = await page.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth,
    dialogs: [...document.querySelectorAll('[role="dialog"]')].map(element => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return { label: element.getAttribute('aria-label'), x, y, width, height }
    }),
  }))
  await test.info().attach(`${name}-dimensions`, { body: JSON.stringify(dimensions), contentType: 'application/json' })
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.width)
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true })
}
test.beforeEach(async ({ browser, page }, info) => {
  page.on('pageerror', error => console.error('Browser runtime error:', error.message))
  await info.attach('browser-version', { body: browser.version(), contentType: 'text/plain' })
})

test('Card create/read/update/archive, due date/activity, shared four views, keyboard DnD and theme', async ({ page }, info) => {
  const theme = info.project.use.colorScheme ?? 'light'
  const fixture = await releaseFixture(page, theme)
  await fixture.openBoard()
  await expect(page.locator('html')).toHaveClass(theme === 'light' ? /light/ : /^(?!.*light)/)
  // Exercise the actual toggle in both directions.
  await page.getByRole('button', { name: /Chuyển sang chế độ/ }).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('fb-theme'))).toBe(theme === 'light' ? 'dark' : 'light')
  await page.getByRole('button', { name: /Chuyển sang chế độ/ }).click()
  const todo = page.locator('section').filter({ has: page.locator(`[data-card-list="${listIds.todo}"]`) })
  await todo.getByRole('button', { name: 'Thêm thẻ', exact: true }).click()
  const create = todo.getByRole('textbox', { name: 'Tiêu đề thẻ công việc', exact: true })
  await create.fill('Synthetic created card'); await create.press('Enter'); await create.press('Escape')
  await expect(todo.getByText('Synthetic created card', { exact: true })).toBeVisible()
  const card = page.locator(`[data-card-id="${cardIds.alpha}"]`)
  await card.locator('[data-card-title]').click()
  const dialog = page.getByRole('dialog')
  const title = dialog.getByRole('textbox', { name: 'Tên thẻ', exact: true })
  await title.fill('Synthetic renamed card'); await title.press('Enter')
  await expect(dialog).toHaveAccessibleName('Chi tiết thẻ: Synthetic renamed card')
  await dialog.getByRole('button', { name: 'Hiện chi tiết', exact: true }).click()
  await expect(dialog.getByText('Chưa có hoạt động.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Ngày hết hạn', exact: true }).click()
  // Use a current-month date so Calendar can show the same Card immediately.
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
  await dialog.getByLabel('Ngày', { exact: true }).fill(date)
  await dialog.getByLabel('Giờ', { exact: true }).fill('17:00')
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dialog.getByText('Synthetic deadline saved')).toBeVisible()
  await snapshot(page, 'card-modal')
  // QA-ATTACH-01 is observed without accepting it as desired behavior.
  let chooserCount = 0
  page.on('filechooser', () => { chooserCount++ })
  await dialog.getByRole('button', { name: 'Đính kèm', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Tệp đính kèm', exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('attachment-sidebar.png'), fullPage: true })
  await info.attach('attachment-observation', { body: JSON.stringify({ chooserCount }), contentType: 'application/json' })
  await dialog.getByRole('button', { name: 'Đóng cửa sổ', exact: true }).click()
  await card.focus(); await page.keyboard.press('Space'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space')
  await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${cardIds.alpha}"]`)).toBeVisible()
  for (const [tab, image] of [['Bảng dữ liệu', 'table'], ['Danh sách', 'list'], ['Lịch', 'calendar'], ['Bảng', 'kanban']]) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    await expect(page.getByRole('tabpanel').getByText('Synthetic renamed card', { exact: true }).first()).toBeVisible()
    await snapshot(page, image)
  }
  await card.locator('[data-card-title]').click()
  await page.getByRole('button', { name: 'Thêm thao tác cho thẻ' }).click()
  await page.getByRole('button', { name: 'Lưu trữ thẻ', exact: true }).click()
  await expect(card).toHaveCount(0)
  expect(fixture.state.cards[0].archived).toBe(true)
  expect(fixture.state.writes).toContain(`PATCH /api/cards/${cardIds.alpha}/due-date`)
  expect(fixture.state.writes).toContain(`PATCH /api/cards/${cardIds.alpha}/move`)
  expect(fixture.state.unexpected).toEqual([])
})

test('Observer can read four views but cannot create, rename, change deadline, archive or drag', async ({ page }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  fixture.state.role = 'Observer'
  await fixture.openBoard()
  await expect(page.getByRole('button', { name: 'Thêm thẻ', exact: true })).toHaveCount(0)
  await expect(page.getByRole('listitem', { name: /^Di chuyển thẻ/ })).toHaveCount(0)
  await page.locator(`[data-card-id="${cardIds.alpha}"] [data-card-title]`).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox', { name: 'Tên thẻ', exact: true })).toHaveAttribute('readonly', '')
  await expect(dialog.getByRole('button', { name: 'Ngày hết hạn', exact: true })).toHaveCount(0)
  // The sidebar is a section-navigation control, including for readers.
  await dialog.getByRole('button', { name: 'Mở ngày hết hạn', exact: true }).click()
  await expect(dialog.getByLabel('Ngày', { exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Lưu', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Lưu trữ thẻ', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Đóng cửa sổ', exact: true }).click()
  for (const tab of ['Bảng dữ liệu', 'Danh sách', 'Lịch', 'Bảng']) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true')
  }
  // Observer can persist personal view preferences; Card/List writes are forbidden.
  expect(fixture.state.writes.filter(write => !/^PUT \/api\/boards\/synthetic-board\/view-configs\//.test(write))).toEqual([])
  expect(fixture.state.unexpected).toEqual([])
})

test('expired socket refreshes once, rejoins Board and delivers notifications; logout/login B hides A on failed reads', async ({ page }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  await fixture.openBoard()
  await expect.poll(() => fixture.state.joins.some(message => message.includes('join_board'))).toBe(true)
  expect(fixture.state.sockets).toHaveLength(1)
  await fixture.state.sockets[0].close({ code: 4401, reason: 'Synthetic expiry' })
  await expect.poll(() => fixture.state.sockets.length).toBe(2)
  await expect.poll(() => fixture.state.socketFrames[1].filter(message => message.includes('join_board')))
    .toEqual([JSON.stringify({ type: 'join_board', boardId: 'synthetic-board' })])
  expect(fixture.state.refreshes).toBe(1)
  fixture.state.sockets[1].send(JSON.stringify({ type: 'notification:read_all', payload: { unreadCount: 0 } }))
  await expect(page.getByRole('button', { name: 'Thông báo', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^Thông báo/ }).click()
  await expect(page.getByRole('dialog', { name: 'Hộp thông báo' }).getByText('Private fixture A')).toBeVisible()
  await snapshot(page, 'notification-A')
  await page.keyboard.press('Escape')
  fixture.state.notificationFailure = true
  await page.getByTitle('Đăng xuất khỏi hệ thống').click()
  await page.getByLabel('Email', { exact: true }).fill('B@example.invalid')
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Synthetic-Only34!')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('flowboard-auth-storage-v2')!).state.user?.id)).toBe('B')
  await expect(page.getByRole('button', { name: 'Xem hồ sơ cá nhân', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Thông báo', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Hộp thông báo' }).getByText('Bạn chưa có thông báo nào')).toBeVisible()
  await expect(page.getByText('Private fixture A')).toHaveCount(0)
  await snapshot(page, 'notification-B')
  expect(fixture.state.unexpected).toEqual([])
})

test('a delayed logout cannot clear the next login refresh cookie', async ({ page, context }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  await fixture.openBoard()
  const origin = new URL(page.url()).origin
  await context.addCookies([{ name: 'refresh_token', value: 'synthetic-refresh-a', url: origin, httpOnly: true }])

  let releaseLogout!: () => void
  const logoutGate = new Promise<void>(resolve => { releaseLogout = resolve })
  const requests: string[] = []
  await page.route('**/api/auth/logout', async route => {
    requests.push('logout')
    await logoutGate
    await route.fulfill({ status: 204, headers: { 'Set-Cookie': 'refresh_token=; Path=/; Max-Age=0; HttpOnly' } })
  })
  await page.route('**/api/auth/login', async route => {
    requests.push('login')
    fixture.state.account = 'B'
    await route.fulfill({
      headers: { 'Set-Cookie': 'refresh_token=synthetic-refresh-b; Path=/; HttpOnly' },
      json: { user: { id: 'B', email: 'B@example.invalid', name: 'Synthetic B', isEmailVerified: true }, accessToken: 'synthetic-B' },
    })
  })

  try {
    await page.getByTitle('Đăng xuất khỏi hệ thống').click()
    await expect.poll(() => requests).toEqual(['logout'])
    await page.getByLabel('Email', { exact: true }).fill('B@example.invalid')
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Synthetic-Only34!')
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Đang đăng nhập...' })).toBeDisabled()
    expect(requests).toEqual(['logout'])
  } finally {
    releaseLogout()
  }

  await expect(page.getByRole('button', { name: 'Xem hồ sơ cá nhân', exact: true })).toBeVisible()
  expect(requests).toEqual(['logout', 'login'])
  expect(await context.cookies(origin)).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'refresh_token', value: 'synthetic-refresh-b', httpOnly: true }),
  ]))
})
