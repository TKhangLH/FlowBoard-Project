import { expect, test } from '@playwright/test'
import { setupMainApp } from './main-app'

test('PBI-021 simulated HTTP: draft, Apply, save failure, F5 and reopening Table View', async ({ page }) => {
  const network = await setupMainApp(page)
  let saved: string[] = []
  let fail = false
  let gets = 0
  const writes: unknown[] = []
  await page.route('**/api/boards/*/cards?**', route => route.fulfill({ json: { data: { cards: [], nextOffset: null } } }))
  await page.route('**/api/boards/*/table-view/preferences', async route => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as { hiddenColumns: string[] }
      writes.push(body)
      if (fail) return route.fulfill({ status: 503, json: { error: { message: 'Synthetic service failure' } } })
      saved = body.hiddenColumns
    } else gets++
    await route.fulfill({ json: { data: { hiddenColumns: saved } } })
  })
  await page.getByRole('tab', { name: 'Table View' }).click()
  await page.getByRole('button', { name: 'Tùy chỉnh cột' }).click()
  await page.getByRole('checkbox', { name: 'Người được gán' }).uncheck()
  await expect(page.getByRole('columnheader', { name: 'Người được gán' })).toBeVisible()
  await page.getByRole('button', { name: 'Áp dụng' }).click()
  await expect(page.getByRole('columnheader', { name: 'Người được gán' })).toHaveCount(0)
  expect(writes).toEqual([{ hiddenColumns: ['assignees'] }])

  await page.reload()
  // The existing app returns to its workspace landing page on F5.
  await page.getByRole('heading', { name: 'Synthetic Workspace', exact: true }).click()
  await page.getByRole('button', { name: /Dự án FlowBoard.*Xem bảng/ }).click()
  await page.getByRole('tab', { name: 'Table View' }).click()
  await expect(page.getByRole('button', { name: 'Tùy chỉnh cột' })).toBeEnabled()
  await expect(page.getByRole('columnheader', { name: 'Người được gán' })).toHaveCount(0)
  expect(gets).toBe(2)

  await page.getByRole('button', { name: 'Tùy chỉnh cột' }).click()
  await page.getByRole('checkbox', { name: 'Người được gán' }).check()
  fail = true
  await page.getByRole('button', { name: 'Áp dụng' }).click()
  await expect(page.getByRole('alert')).toHaveText('Không thể lưu tùy chỉnh. Vui lòng thử lại sau.')
  await expect(page.getByRole('columnheader', { name: 'Người được gán' })).toHaveCount(0)
  fail = false
  await page.getByRole('button', { name: 'Áp dụng' }).click()
  await expect(page.getByRole('columnheader', { name: 'Người được gán' })).toBeVisible()
  expect(writes.at(-1)).toEqual({ hiddenColumns: [] })
  await page.getByRole('tab', { name: 'Kanban' }).click()
  await page.getByRole('tab', { name: 'Table View' }).click()
  await expect(page.getByRole('button', { name: 'Tùy chỉnh cột' })).toBeEnabled()
  expect(gets).toBe(3)
  expect(network.unexpected).toEqual([])
})
