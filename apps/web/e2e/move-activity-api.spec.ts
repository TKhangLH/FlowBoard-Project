import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { setupMainApp, cardTitles, listIds } from './main-app'

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const now = '2026-11-05T10:00:00.000Z'
const content = `Synthetic Actor đã di chuyển thẻ '${cardTitles.alpha}' từ 'Cần làm' sang 'Doing'`
const dto = { id, listId: listIds.doing, title: cardTitles.alpha, position: 'a5', dueDate: null, createdAt: now, updatedAt: now }
const activity = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', cardId: id,
  actorId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', actorName: 'Synthetic Actor', type: 'CARD_MOVED', content, createdAt: now }
async function setup(page: Page) {
  const network = await setupMainApp(page)
  await page.route(`**/api/cards/${id}/checklists`, route => route.fulfill({ json: { data: { checklists: [] } } }))
  return network
}
async function dragToDoing(page: Page) {
  const title = page.locator(`[data-card-id="${id}"] [data-card-title]`)
  const from = (await title.boundingBox())!
  const target = (await page.locator(`[data-card-list="${listIds.doing}"] [data-card-id]`).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 4 })
  await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 12 })
  await expect(page.locator(`[data-drop-placeholder="${listIds.doing}:0"]`)).toBeVisible()
  await page.mouse.up()
}
async function openModal(page: Page) {
  await page.locator(`[data-card-id="${id}"]`).getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click({ delay: 100 })
}

test('simulated HTTP: real mouse drag PATCH succeeds; reopened Modal GET returns CARD_MOVED and displays source/destination', async ({ page }) => {
  const network = await setup(page)
  let committed = false
  let patches = 0
  await page.route(`**/api/cards/${id}/activities?limit=100`, route => route.fulfill({ json: { data: committed ? [activity] : [] } }))
  await page.route(`**/api/cards/${id}/move`, route => {
    expect(route.request().method()).toBe('PATCH')
    expect(route.request().postDataJSON()).toEqual({ targetListId: listIds.doing, prevKey: null, nextKey: 'aA' })
    committed = true
    patches++
    return route.fulfill({ status: 200, json: { data: dto } })
  })
  await openModal(page)
  await expect(page.getByText('Chưa có hoạt động.')).toBeVisible()
  await page.getByRole('button', { name: 'Đóng cửa sổ' }).click()
  const patched = page.waitForResponse(response => new URL(response.url()).pathname === `/api/cards/${id}/move`)
  await dragToDoing(page)
  const response = await patched
  expect(response.status()).toBe(200)
  expect(await response.json()).toEqual({ data: dto })
  await expect(page.getByText('Đang lưu vị trí…')).toHaveCount(0)
  await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${id}"]`)).toBeVisible()
  const activities = page.waitForResponse(response => new URL(response.url()).pathname === `/api/cards/${id}/activities`)
  await openModal(page)
  const read = await activities
  expect(read.request().method()).toBe('GET')
  expect(await read.json()).toEqual({ data: [activity] })
  await expect(page.getByRole('dialog').getByText(content)).toBeVisible()
  await expect(page.getByRole('dialog').getByText('Synthetic Actor', { exact: true })).toBeVisible()
  expect(patches).toBe(1)
  expect(network.unexpected).toEqual([])
})

test('simulated HTTP: failed mouse drag rolls back and displays error; activities remain empty', async ({ page }) => {
  const network = await setup(page)
  let patches = 0
  await page.route(`**/api/cards/${id}/move`, route => {
    patches++
    return route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'Thử lại sau.' } } })
  })
  await page.route(`**/api/cards/${id}/activities?limit=100`, route => route.fulfill({ json: { data: [] } }))
  await dragToDoing(page)
  await expect(page.getByText('Không thể lưu vị trí thẻ. Thử lại sau.')).toBeVisible()
  await expect(page.locator(`[data-card-list="${listIds.todo}"] [data-card-id="${id}"]`)).toBeVisible()
  await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${id}"]`)).toHaveCount(0)
  await openModal(page)
  await expect(page.getByText('Chưa có hoạt động.')).toBeVisible()
  expect(patches).toBe(1)
  expect(network.unexpected).toEqual([])
})

test('simulated HTTP: mouse drag into an empty List lets the server allocate and reopening reads CARD_MOVED', async ({ page }) => {
  const network = await setup(page)
  const movedContent = `Synthetic Actor đã di chuyển thẻ '${cardTitles.alpha}' từ 'Cần làm' sang 'Đang thực hiện'`
  let committed = false
  await page.route(`**/api/cards/${id}/move`, route => {
    expect(route.request().postDataJSON()).toEqual({ targetListId: listIds.empty, prevKey: null, nextKey: null })
    committed = true
    return route.fulfill({ json: { data: { ...dto, listId: listIds.empty, position: 'a0' } } })
  })
  await page.route(`**/api/cards/${id}/activities?limit=100`, route => route.fulfill({ json: {
    data: committed ? [{ ...activity, content: movedContent, metadata: { fromListTitle: 'Cần làm', toListTitle: 'Đang thực hiện' } }] : [],
  } }))
  const from = (await page.locator(`[data-card-id="${id}"] [data-card-title]`).boundingBox())!
  const target = (await page.locator(`[data-card-list="${listIds.empty}"]`).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 4 })
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 })
  await expect(page.locator(`[data-drop-placeholder="${listIds.empty}:0"]`)).toBeVisible()
  await page.mouse.up()
  await expect(page.getByText('Đang lưu vị trí…')).toHaveCount(0)
  await expect(page.locator(`[data-card-list="${listIds.empty}"] [data-card-id="${id}"]`)).toBeVisible()
  await openModal(page)
  await expect(page.getByRole('dialog').getByText(movedContent, { exact: true })).toBeVisible()
  expect(committed).toBe(true)
  expect(network.unexpected).toEqual([])
})
