import { expect, test } from '@playwright/test'
import { setupMainApp, cardIds, cardTitles, listIds } from './main-app'
import { activityFixture } from '../src/mock/activityFixture'

test('simulated HTTP: creating a Card displays CARD_CREATED returned by GET, not a client-generated entry', async ({ page }) => {
  const network = await setupMainApp(page)
  const id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  const history = activityFixture(id).slice(4)
  await page.route(`**/api/cards/${id}/activities?limit=100`, route => route.fulfill({ json: { data: history } }))
  const list = page.getByRole('region', { name: 'Cần làm', exact: true })
  await list.getByRole('button', { name: 'Thêm thẻ', exact: true }).click()
  await list.getByRole('textbox').fill(cardTitles.alpha)
  await list.getByRole('button', { name: 'Thêm thẻ', exact: true }).click()
  await page.locator(`[data-card-id="${id}"]`).getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
  const log = page.getByRole('region', { name: 'Nhật ký hoạt động' })
  await expect(log.getByRole('listitem')).toHaveCount(1)
  await expect(log.getByText(history[0].content, { exact: true })).toBeVisible()
  await expect(log.getByText('Admin User', { exact: true })).toBeVisible()
  await expect(log.locator('time')).toHaveAttribute('datetime', history[0].createdAt)
  expect(network.writes).toEqual([`POST /api/boards/synthetic-board/lists/${listIds.todo}/cards`])
  expect(network.unexpected).toEqual([])
})

test('simulated HTTP: browser rename PATCH refreshes timeline, retaining the historical creation title', async ({ page }) => {
  const network = await setupMainApp(page)
  const history = activityFixture(cardIds.alpha).slice(3)
  let saved = false
  let writes = 0
  await page.route(`**/api/cards/${cardIds.alpha}/activities?limit=100`, route => route.fulfill({ json: { data: saved ? history : [] } }))
  await page.route(`**/api/cards/${cardIds.alpha}`, route => {
    expect(route.request().method()).toBe('PATCH')
    expect(route.request().postDataJSON()).toEqual({ title: 'Thiết kế UI đăng nhập' })
    writes++
    saved = true
    return route.fulfill({ json: { data: { id: cardIds.alpha, listId: listIds.todo,
      title: 'Thiết kế UI đăng nhập', position: 'aA', dueDate: null,
      createdAt: '2026-01-01T10:00:00.000Z', updatedAt: '2026-01-01T10:15:00.000Z' } } })
  })
  await page.getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
  await expect(page.getByText('Chưa có hoạt động.')).toBeVisible()
  await page.getByRole('button', { name: 'Đổi tên thẻ' }).click()
  await page.getByRole('textbox', { name: 'Tên thẻ' }).fill('Thiết kế UI đăng nhập')
  await page.getByRole('button', { name: 'Lưu tên thẻ' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toHaveAccessibleName('Chi tiết thẻ: Thiết kế UI đăng nhập')
  const rows = dialog.getByRole('region', { name: 'Nhật ký hoạt động' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  for (const [index, entry] of history.entries()) {
    await expect(rows.nth(index).getByText(entry.content, { exact: true })).toBeVisible()
    await expect(rows.nth(index).locator('time')).toHaveAttribute('datetime', entry.createdAt)
  }
  await expect(dialog.getByText(history[1].content)).toBeVisible()
  expect(writes).toBe(1)
  await page.getByRole('button', { name: 'Đóng cửa sổ' }).click()
  await expect(page.locator(`[data-card-id="${cardIds.alpha}"] [data-card-title]`)).toHaveText('Thiết kế UI đăng nhập')
  expect(network.unexpected).toEqual([])
})

test('simulated HTTP: displays all six BDD timeline expectations with API actor/content/time and retry', async ({ page }) => {
  const network = await setupMainApp(page)
  const history = activityFixture(cardIds.alpha)
  let reads = 0
  let retryRequested = false
  await page.route(`**/api/cards/${cardIds.alpha}/activities?limit=100`, route => {
    reads++
    // StrictMode can abort an initial read and mount the effect again. Keep the
    // service unavailable until the explicit retry, regardless of read count.
    if (!retryRequested) return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } } })
    return route.fulfill({ json: { data: history } })
  })
  await page.getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
  await expect(page.getByText('Không thể tải nhật ký hoạt động.')).toBeVisible()
  const failedReads = reads
  retryRequested = true
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  const rows = page.getByRole('region', { name: 'Nhật ký hoạt động' }).getByRole('listitem')
  await expect(rows).toHaveCount(5)
  for (const [index, entry] of history.entries()) {
    await expect(rows.nth(index).getByText(entry.content, { exact: true })).toBeVisible()
    await expect(rows.nth(index).getByText(entry.actorName, { exact: true })).toBeVisible()
    await expect(rows.nth(index).locator('time')).toHaveAttribute('datetime', entry.createdAt)
  }
  expect(failedReads).toBeGreaterThan(0)
  expect(reads).toBeGreaterThan(failedReads)
  expect(network.writes).toEqual([])
  expect(network.unexpected).toEqual([])
})
