import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { setupMainApp, cardTitles, listIds } from './main-app'

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const timestamp = '2026-11-04T00:00:00.000Z'
const path = `/api/cards/${id}/due-date`
const card = (page: Page) => page.locator(`[data-card-id="${id}"]`)
const dto = (dueDate: string | null) => ({ id, listId: listIds.todo, title: cardTitles.alpha,
  position: 'a0', dueDate, createdAt: timestamp, updatedAt: timestamp })
async function setup(page: Page) {
  const network = await setupMainApp(page)
  await page.addInitScript(() => {
    const stored = JSON.parse(localStorage.getItem('flowboard-boards-storage-api')!)
    const board = stored.state.boards[0]
    board.labels = [{ id: 'bug', name: 'Bug', color: 'red' }]
    const alpha = board.lists[0].cards[0]
    alpha.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    alpha.labelIds = ['bug']
    localStorage.setItem('flowboard-boards-storage-api', JSON.stringify(stored))
  })
  await network.open()
  return network
}
async function open(page: Page) {
  await card(page).getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ngày hết hạn', exact: true }).click()
}
async function fill(page: Page) {
  await page.getByRole('dialog').getByLabel('Ngày', { exact: true }).fill('2026-12-30')
  await page.getByRole('dialog').getByLabel('Giờ', { exact: true }).fill('17:00')
}
test.use({ timezoneId: 'Asia/Ho_Chi_Minh' })

test('API simulated: pending, one PATCH, failure retains draft, retry, null removal, labels', async ({ page }) => {
  const network = await setup(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const bodies: unknown[] = []
  await page.route(`**${path}`, async route => {
    expect(route.request().method()).toBe('PATCH')
    bodies.push(route.request().postDataJSON())
    if (bodies.length === 1) {
      await gate
      return route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'Thử lại sau.' } } })
    }
    return route.fulfill({ json: { data: dto(route.request().postDataJSON().dueDate) } })
  })
  await open(page); await fill(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Lưu', exact: true })).toBeDisabled()
  await expect(dialog.getByLabel('Ngày', { exact: true })).toBeDisabled()
  await expect(card(page).locator('time')).toHaveCount(0)
  expect(bodies).toEqual([{ dueDate: '2026-12-30T10:00:00.000Z' }])
  release()
  await expect(dialog.getByRole('alert')).toHaveText('Thử lại sau.')
  await expect(dialog.getByRole('alert')).toHaveAttribute('data-error-code', 'SERVICE_UNAVAILABLE')
  await expect(dialog.getByLabel('Ngày', { exact: true })).toHaveValue('2026-12-30')
  await expect(dialog.getByLabel('Giờ', { exact: true })).toHaveValue('17:00')
  await expect(card(page).locator('time')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(card(page).locator('time')).toHaveAttribute('datetime', '2026-12-30T10:00:00.000Z')
  await expect(dialog.locator('time')).toHaveText('30/12/2026 17:00')
  await expect(card(page).locator('[data-label-id="bug"]')).toBeVisible()
  await expect(dialog.getByText('Hạn chót chưa lưu lên máy chủ', { exact: false })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Ngày hết hạn', exact: true }).click()
  await dialog.getByRole('button', { name: 'Xóa ngày hết hạn' }).click()
  await expect(card(page).locator('time')).toHaveCount(0)
  expect(bodies).toEqual([{ dueDate: '2026-12-30T10:00:00.000Z' }, { dueDate: '2026-12-30T10:00:00.000Z' }, { dueDate: null }])
  expect(network.unexpected).toEqual([])
})

test('API simulated: live overdue and DnD into/out of Done preserve deadline and labels', async ({ page }) => {
  const network = await setup(page)
  await page.clock.install({ time: new Date('2026-12-30T09:59:58Z') })
  await page.clock.pauseAt(new Date('2026-12-30T09:59:59Z'))
  await page.route(`**${path}`, route => route.fulfill({ json: { data: { ...dto(route.request().postDataJSON().dueDate), isOverdue: false } } }))
  await open(page); await fill(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(card(page).locator('time')).toBeVisible()
  await page.clock.runFor(1_001)
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'true')
  await expect(page.getByRole('dialog').getByText('· Quá hạn')).toBeVisible()
  await page.clock.resume()
  await page.keyboard.press('Escape')
  const todo = page.locator('section').filter({ has: page.locator(`[data-card-list="${listIds.todo}"]`) })
  await todo.getByRole('heading', { name: 'Cần làm', exact: true }).click()
  const title = todo.getByRole('textbox', { name: 'Đổi tên danh sách' })
  await title.fill('Done'); await title.press('Enter')
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'false')
  await card(page).focus()
  await page.keyboard.press('Space'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space')
  await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${id}"]`)).toBeVisible()
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'true')
  await expect(card(page).locator('[data-label-id="bug"]')).toBeVisible()
  await expect(card(page).locator('time')).toHaveText('30/12/2026 17:00')
  expect(network.unexpected).toEqual([])
})

test('API simulated: a missing route on old backend does not save locally', async ({ page }) => {
  const network = await setup(page)
  await page.route(`**${path}`, route => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Route chưa tồn tại.' } } }))
  await open(page); await fill(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Route chưa tồn tại.')
  await expect(card(page).locator('time')).toHaveCount(0)
  await expect(page.getByLabel('Ngày', { exact: true })).toHaveValue('2026-12-30')
  expect(network.unexpected).toEqual([])
})
