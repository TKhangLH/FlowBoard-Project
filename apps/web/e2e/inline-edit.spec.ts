import { expect, test } from '@playwright/test'
import { setupMainApp, cardIds, cardTitles, listIds } from './main-app'

test('double-click edits without opening Modal; Enter saves one PATCH and Details shows updated title', async ({ page }) => {
  await setupMainApp(page)
  const writes: unknown[] = []
  await page.route(`**/api/cards/${cardIds.alpha}`, async route => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({ json: { data: { id: cardIds.alpha, listId: listIds.todo,
      title: 'Tên mới 023', position: 'aA', dueDate: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' } } })
  })
  const title = page.locator(`[data-card-id="${cardIds.alpha}"] [data-card-title]`)
  await title.dblclick()
  const input = page.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${cardTitles.alpha}` })
  await expect(input).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await input.fill('Tên mới 023')
  await input.press('Enter')
  await expect(title).toHaveText('Tên mới 023')
  expect(writes).toEqual([{ title: 'Tên mới 023' }])
  await page.getByRole('button', { name: 'Mở chi tiết thẻ Tên mới 023' }).click()
  await expect(page.getByRole('dialog')).toContainText('Chi tiết thẻ: Tên mới 023')
})

test('single click opens Modal; pencil, invalid input, Escape and blur work on the main Board', async ({ page }) => {
  await setupMainApp(page)
  await page.locator(`[data-card-id="${cardIds.alpha}"] [data-card-title]`).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Đóng cửa sổ' }).click()
  await page.getByRole('button', { name: `Chỉnh sửa tiêu đề thẻ ${cardTitles.alpha}` }).click()
  const input = page.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${cardTitles.alpha}` })
  await input.fill('   ')
  await input.press('Enter')
  await expect(page.getByRole('alert')).toBeVisible()
  await input.press('Escape')
  await expect(input).toHaveCount(0)
  const writes: unknown[] = []
  await page.route(`**/api/cards/${cardIds.alpha}`, async route => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({ status: 500, json: { message: 'Không lưu được tên.' } })
  })
  await page.getByRole('button', { name: `Chỉnh sửa tiêu đề thẻ ${cardTitles.alpha}` }).click()
  await input.fill('Bản nháp')
  await input.press('Tab')
  await expect(page.getByRole('alert')).toContainText('Không lưu được tên.')
  await expect(input).toHaveValue('Bản nháp')
  expect(writes).toEqual([{ title: 'Bản nháp' }])
  await input.press('Escape')
  await expect(input).toHaveCount(0)
})
