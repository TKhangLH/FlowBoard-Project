import { expect, test } from '@playwright/test'

// Preparation only: no backend responses are intercepted, and no business API
// should be called before an operator supplies a verified synthetic fixture.
test('harness preparation: empty IDs and no session cannot call the backend', async ({ page }) => {
  const apiRequests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.method())
  })
  await page.goto('/e2e/comments-real.html')
  await expect(page.getByRole('heading', { name: 'FE018 — harness HTTP thật' })).toBeVisible()
  for (const name of ['workspaceId', 'boardId', 'listId', 'cardId']) {
    await expect(page.getByLabel(`${name} (UUID fixture)`)).toHaveValue('')
  }
  const connect = page.getByRole('button', { name: 'Kết nối fixture qua HTTP thật' })
  await expect(connect).toBeDisabled()
  await page.getByRole('checkbox').check()
  await expect(connect).toBeDisabled()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(apiRequests).toEqual([])
})

test('harness preparation: refuses data=mock without calling the backend', async ({ page }) => {
  const apiRequests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.method())
  })
  await page.goto('/e2e/comments-real.html?data=mock')
  await expect(page.getByText('Harness chỉ dùng ở dev, không dùng mock mode.')).toBeVisible()
  await expect(page.getByRole('button')).toHaveCount(0)
  expect(apiRequests).toEqual([])
})
