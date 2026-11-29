import { expect, test } from '@playwright/test'
import { releaseFixture } from './pbi034.fixture'
import { cardIds, cardTitles, listIds } from './main-app'

// Independent coverage: a DnD failure must not prevent Calendar/mobile QA.
test('four shared Card views and archive independently of keyboard DnD', async ({ page, browser }, info) => {
  await info.attach('browser-version', { body: browser.version(), contentType: 'text/plain' })
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  fixture.state.cards[0].dueDate = new Date().toISOString()
  await fixture.openBoard()
  for (const [tab, image] of [['Bảng dữ liệu', 'table'], ['Danh sách', 'list'], ['Lịch', 'calendar'], ['Bảng', 'kanban']]) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    await expect(page.getByRole('tabpanel').getByText(cardTitles.alpha, { exact: true }).first()).toBeVisible()
    const dimensions = await page.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth }))
    await info.attach(`${image}-dimensions`, { body: JSON.stringify(dimensions), contentType: 'application/json' })
    expect(dimensions.document).toBeLessThanOrEqual(dimensions.width)
    await page.screenshot({ path: info.outputPath(`${image}.png`), fullPage: true })
  }
  const card = page.locator(`[data-card-id="${cardIds.alpha}"]`)
  await card.locator('[data-card-title]').click()
  await page.getByRole('button', { name: 'Thêm thao tác cho thẻ' }).click()
  await page.getByRole('button', { name: 'Lưu trữ thẻ', exact: true }).click()
  await expect(card).toHaveCount(0)
  expect(fixture.state.cards[0].archived).toBe(true)
  expect(fixture.state.writes).toContain(`PATCH /api/cards/${cardIds.alpha}/archive`)
  expect(fixture.state.unexpected).toEqual([])
})

test('keyboard move waits for the destination feedback before dropping', async ({ page }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  await fixture.openBoard()
  await page.locator(`[data-card-id="${cardIds.alpha}"]`).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator(`[data-drop-placeholder="${listIds.doing}:0"]`)).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${cardIds.alpha}"]`)).toBeVisible()
  expect(fixture.state.writes).toContain(`PATCH /api/cards/${cardIds.alpha}/move`)
  expect(fixture.state.unexpected).toEqual([])
})
