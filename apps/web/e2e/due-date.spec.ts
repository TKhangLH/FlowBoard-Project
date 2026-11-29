import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import { cardTitles, listIds, setupMainApp } from './main-app'

const dueCardId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const dueDatePath = `/api/cards/${dueCardId}/due-date`
// Simulated HTTP only: metadata/cache bootstrap cannot verify persistence after F5.
async function setupDueDateApp(page: Page) {
  const network = await setupMainApp(page)
  const dueDateBodies: { dueDate: string | null }[] = []
  await page.addInitScript(() => {
    const stored = JSON.parse(localStorage.getItem('flowboard-boards-storage-api')!)
    stored.state.boards[0].lists[0].cards[0].id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    localStorage.setItem('flowboard-boards-storage-api', JSON.stringify(stored))
  })
  await page.route(`**${dueDatePath}`, route => {
    expect(route.request().method()).toBe('PATCH')
    const body = route.request().postDataJSON() as { dueDate: string | null }
    expect(Object.keys(body)).toEqual(['dueDate'])
    if (body.dueDate !== null) expect(new Date(body.dueDate).toISOString()).toBe(body.dueDate)
    dueDateBodies.push(body)
    network.writes.push(`PATCH ${dueDatePath}`)
    const now = '2026-11-04T00:00:00.000Z'
    return route.fulfill({ json: { data: { id: dueCardId, listId: listIds.todo,
      title: cardTitles.alpha, position: 'a0', dueDate: body.dueDate, createdAt: now, updatedAt: now } } })
  })
  await network.open()
  return Object.assign(network, { dueDateBodies })
}

const test = base.extend<{ network: Awaited<ReturnType<typeof setupDueDateApp>> }>({
  network: [async ({ page }, use) => {
    const network = await setupDueDateApp(page)
    await use(network)
    expect(network.unexpected).toEqual([])
  }, { auto: true }],
})
test.use({ timezoneId: 'Asia/Ho_Chi_Minh' })
const card = (page: Page) => page.locator(`[data-card-id="${dueCardId}"]`)
async function open(page: Page) {
  await card(page).getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ngày hết hạn', exact: true }).click()
}
async function fill(page: Page, date: string, time: string) {
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Ngày', { exact: true }).fill(date)
  await dialog.getByLabel('Giờ', { exact: true }).fill(time)
}

test('PO set/edit/remove on /, local timezone, draft cancellation and labels regression', async ({ page, network }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T09:59:59Z'))
  // Keep a real PBI-014 assignment while modifying the due date.
  await page.getByRole('button', { name: 'Quản lý nhãn' }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Tạo nhãn mới' }).click()
  await dialog.getByLabel('Tên nhãn').fill('Feature')
  await dialog.getByRole('radio', { name: 'Xanh lá', exact: true }).check()
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await page.keyboard.press('Escape')
  await open(page)
  dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Vui lòng chọn ngày và giờ thực tế hợp lệ.')
  await fill(page, '2026-12-30', '17:00')
  await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
  await expect(card(page).locator('[data-due-date]')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Ngày hết hạn', exact: true }).click()
  await expect(dialog.getByLabel('Ngày', { exact: true })).toHaveValue('')
  await fill(page, '2026-12-30', '17:00')
  await page.keyboard.press('Escape')
  await expect(card(page).locator('[data-due-date]')).toHaveCount(0)
  await open(page)
  await expect(dialog.getByLabel('Ngày', { exact: true })).toHaveValue('')
  await fill(page, '2026-12-30', '17:00')
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dialog.locator('time')).toHaveText('30/12/2026 17:00')
  await expect(card(page).locator('time')).toHaveText('30/12/2026 17:00')
  await expect(card(page).locator('time')).toHaveAttribute('datetime', '2026-12-30T10:00:00.000Z')
  await dialog.getByRole('button', { name: 'Thêm nhãn', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Feature', exact: true }).check()
  await dialog.getByRole('button', { name: 'Ngày hết hạn', exact: true }).click()
  await expect(dialog.getByLabel('Ngày', { exact: true })).toHaveValue('2026-12-30')
  await expect(dialog.getByLabel('Giờ', { exact: true })).toHaveValue('17:00')
  await fill(page, '2026-12-31', '10:00')
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(card(page).locator('time')).toHaveText('31/12/2026 10:00')
  await expect(card(page).locator('[data-label-color="green"]')).toContainText('Feature')
  await expect(dialog.locator('ul [data-label-color="green"]')).toContainText('Feature')
  await dialog.getByRole('button', { name: 'Ngày hết hạn', exact: true }).click()
  await dialog.getByRole('button', { name: 'Xóa ngày hết hạn' }).click()
  await expect(card(page).locator('time')).toHaveCount(0)
  await expect(dialog.locator('time')).toHaveCount(0)
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'false')
  await expect(dialog.getByText('Hạn chót chưa lưu lên máy chủ', { exact: false })).toHaveCount(0)
  expect(network.writes).toEqual(Array(3).fill(`PATCH ${dueDatePath}`))
  expect(network.dueDateBodies).toEqual([
    { dueDate: '2026-12-30T10:00:00.000Z' }, { dueDate: '2026-12-31T03:00:00.000Z' }, { dueDate: null },
  ])
})

test('automatically warns strictly after deadline in Kanban and Modal; picker controls never drag', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T09:59:58Z') })
  await page.clock.pauseAt(new Date('2026-12-30T09:59:59Z'))
  await open(page)
  await fill(page, '2026-12-30', '17:00')
  const dialog = page.getByRole('dialog')
  for (const control of [dialog.getByLabel('Ngày', { exact: true }), dialog.getByLabel('Giờ', { exact: true })]) {
    const rect = (await control.boundingBox())!
    await page.mouse.move(rect.x + 5, rect.y + 5); await page.mouse.down()
    await page.mouse.move(rect.x + 35, rect.y + 15, { steps: 4 })
    await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
    await page.mouse.up()
  }
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Ngày hết hạn', exact: true })).toBeVisible()
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'false')
  await page.clock.runFor(1_000)
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'false')
  await page.clock.runFor(1)
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'true')
  await expect(dialog.getByText('· Quá hạn')).toBeVisible()
  await expect(card(page).getByText('· Quá hạn')).toBeAttached()
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCSS('border-color', 'rgb(220, 38, 38)')
})

test('Doing warns, drag into Done clears warning, drag out restores it, remove clears both', async ({ page, network }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T10:00:00Z'))
  await open(page); await fill(page, '2026-12-30', '17:00')
  await page.getByRole('dialog').getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(card(page).locator('time')).toHaveText('30/12/2026 17:00')
  await page.keyboard.press('Escape')
  async function move(direction: 'ArrowLeft' | 'ArrowRight') {
    await card(page).focus()
    await page.keyboard.press('Space'); await page.keyboard.press(direction); await page.keyboard.press('Space')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await move('ArrowRight')
  await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${dueCardId}"]`)).toBeVisible()
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'true')
  // Existing List rename API fixture supports this List, no new endpoint is invented.
  const todo = page.locator('section').filter({ has: page.locator(`[data-card-list="${listIds.todo}"]`) })
  await todo.getByRole('heading', { name: 'Cần làm', exact: true }).click()
  const title = todo.getByRole('textbox', { name: 'Đổi tên danh sách' })
  await title.fill('Done'); await title.press('Enter')
  await expect(todo.getByRole('heading', { name: 'Done', exact: true })).toBeVisible()
  await move('ArrowLeft')
  await expect(page.locator(`[data-card-list="${listIds.todo}"] [data-card-id="${dueCardId}"]`)).toBeVisible()
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'false')
  await expect(card(page).getByText('· Quá hạn')).toHaveCount(0)
  await move('ArrowRight')
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'true')
  await expect(card(page).locator('time')).toHaveText('30/12/2026 17:00')
  await todo.getByRole('heading', { name: 'Done', exact: true }).click()
  await title.fill('Hoàn thành'); await title.press('Enter')
  await expect(todo.getByRole('heading', { name: 'Hoàn thành', exact: true })).toBeVisible()
  await move('ArrowLeft')
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'false')
  await open(page)
  await expect(page.getByRole('dialog').getByText('· Quá hạn')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await move('ArrowRight')
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'true')
  await open(page)
  await page.getByRole('button', { name: 'Xóa ngày hết hạn' }).click()
  await expect(card(page)).toHaveAttribute('data-card-overdue', 'false')
  await expect(page.getByRole('dialog').locator('time')).toHaveCount(0)
  expect(network.writes).toEqual([
    `PATCH ${dueDatePath}`,
    `PATCH /api/cards/${dueCardId}/move`,
    `PATCH /api/boards/synthetic-board/lists/${listIds.todo}`,
    `PATCH /api/cards/${dueCardId}/move`,
    `PATCH /api/cards/${dueCardId}/move`,
    `PATCH /api/boards/synthetic-board/lists/${listIds.todo}`,
    `PATCH /api/cards/${dueCardId}/move`,
    `PATCH /api/cards/${dueCardId}/move`,
    `PATCH ${dueDatePath}`,
  ])
  expect(network.dueDateBodies).toEqual([{ dueDate: '2026-12-30T10:00:00.000Z' }, { dueDate: null }])
})

test('Observer has no due date editor on the main entry', async ({ page, network }) => {
  await network.open('Observer')
  await card(page).getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Hạn chót của thẻ' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ngày hết hạn', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Xóa ngày hết hạn' })).toHaveCount(0)
  expect(network.writes).toEqual([])
})
