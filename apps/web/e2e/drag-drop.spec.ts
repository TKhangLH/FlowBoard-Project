import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import { cardIds, cardTitles, listIds, setupMainApp } from './main-app'

const test = base.extend<{ network: Awaited<ReturnType<typeof setupMainApp>> }>({
  network: [async ({ page }, use) => {
    const network = await setupMainApp(page)
    await use(network)
    expect(network.unexpected).toEqual([])
  }, { auto: true }],
})
type ListName = keyof typeof listIds
type CardName = keyof typeof cardTitles

async function cards(page: Page, list: ListName) {
  return page.locator(`[data-card-list="${listIds[list]}"] [data-card-id]`).evaluateAll((elements, ids) => elements.map(element =>
    Object.entries(ids).find(([, id]) => id === element.getAttribute('data-card-id'))?.[0] ?? element.getAttribute('data-card-id')), cardIds)
}
async function start(page: Page, card: CardName, origin: 'title' | 'background' = 'title') {
  const surface = page.getByRole('listitem', { name: `Di chuyển thẻ ${cardTitles[card]}` })
  await expect(surface).toBeVisible()
  await surface.scrollIntoViewIfNeeded()
  const target = origin === 'title' ? surface.locator('[data-card-title]') : surface
  const rect = (await target.boundingBox())!
  const x = origin === 'title' ? rect.x + rect.width / 2 : rect.x + rect.width - 5
  const y = origin === 'title' ? rect.y + rect.height / 2 : rect.y + rect.height - 5
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 12, y, { steps: 4 })
}
async function pointAt(page: Page, list: ListName, card?: CardName, edge: 'top' | 'bottom' = 'top') {
  const element = card ? page.locator(`[data-card-list="${listIds[list]}"] [data-card-id="${cardIds[card]}"]`) : page.locator(`[data-card-list="${listIds[list]}"]`)
  const rect = (await element.boundingBox())!
  await page.mouse.move(rect.x + rect.width / 2, card ? edge === 'top' ? rect.y + 2 : rect.y + rect.height - 2 : rect.y + rect.height / 2, { steps: 12 })
}

test('PO scenarios: reorder, placeholder/highlight and transfer into an empty List on /', async ({ page, network }) => {
  await expect(page.getByText('Vị trí thẻ chưa lưu lên máy chủ.', { exact: true })).toHaveCount(0)
  await start(page, 'beta'); await pointAt(page, 'todo', 'alpha')
  await expect(page.locator(`[data-drop-placeholder="${listIds.todo}:0"]`)).toBeVisible()
  await page.mouse.up()
  await expect.poll(() => cards(page, 'todo')).toEqual(['beta', 'alpha', 'gamma'])
  await expect(page.getByText('Vị trí thẻ chưa lưu lên máy chủ.', { exact: true })).toHaveCount(0)
  await start(page, 'beta'); await pointAt(page, 'todo', 'gamma', 'bottom'); await page.mouse.up()
  await expect.poll(() => cards(page, 'todo')).toEqual(['alpha', 'gamma', 'beta'])
  await start(page, 'gamma'); await pointAt(page, 'todo', 'beta', 'bottom'); await page.mouse.up()
  await expect.poll(() => cards(page, 'todo')).toEqual(['alpha', 'beta', 'gamma'])
  await start(page, 'alpha', 'background'); await pointAt(page, 'empty')
  await expect(page.locator(`[data-drop-placeholder="${listIds.empty}:0"]`)).toBeVisible()
  await expect(page.locator(`[data-card-list="${listIds.empty}"]`)).toHaveClass(/ring-2/)
  await page.mouse.up()
  await expect.poll(() => cards(page, 'empty')).toEqual(['alpha'])
  await expect.poll(() => cards(page, 'todo')).toEqual(['beta', 'gamma'])
  await start(page, 'beta'); await pointAt(page, 'doing', 'delta'); await page.mouse.up()
  await expect.poll(() => cards(page, 'doing')).toEqual(['beta', 'delta'])
  await start(page, 'gamma'); await pointAt(page, 'doing', 'delta', 'bottom'); await page.mouse.up()
  await expect.poll(() => cards(page, 'doing')).toEqual(['beta', 'delta', 'gamma'])
  await expect(page.locator('[data-card-id]')).toHaveCount(4)
  expect(network.writes).toEqual(['beta', 'beta', 'gamma', 'alpha', 'beta', 'gamma'].map(card => `PATCH /api/cards/${cardIds[card as CardName]}/move`))
  // Existing Board navigation, without rebuilding a special DnD page.
  // A deliberate next click must outlast the pointer sensor's trailing-click
  // suppression, which prevents the drop itself from opening another control.
  await page.getByRole('button', { name: 'Quay lại bảng công việc', exact: true }).click({ delay: 100 })
  await page.getByRole('button', { name: /Dự án FlowBoard.*Xem bảng/ }).click()
  await expect.poll(() => cards(page, 'doing')).toEqual(['beta', 'delta', 'gamma'])
  await expect(page.getByText('Vị trí thẻ chưa lưu lên máy chủ.', { exact: true })).toHaveCount(0)
})

test('PBI-013: saved drop order survives F5 and catalog refresh', async ({ page, network }) => {
  await start(page, 'beta'); await pointAt(page, 'todo', 'alpha'); await page.mouse.up()
  await expect.poll(() => cards(page, 'todo')).toEqual(['beta', 'alpha', 'gamma'])
  await expect(page.getByText('Đang lưu vị trí…')).toHaveCount(0)
  expect(network.writes).toEqual([`PATCH /api/cards/${cardIds.beta}/move`])
  // Verify the saved move is still present after reading the active catalog again.
  await page.reload()
  await page.getByRole('heading', { name: 'Synthetic Workspace', exact: true }).click()
  const catalog = page.waitForResponse(r => new URL(r.url()).pathname === '/api/boards/synthetic-board/cards' && r.ok())
  await page.getByRole('button', { name: /Dự án FlowBoard.*Xem bảng/ }).click()
  await catalog
  await expect.poll(() => cards(page, 'todo')).toEqual(['beta', 'alpha', 'gamma'])
  expect(network.writes).toHaveLength(1)
})

test('Escape/outside cancel without move requests; add Card and rename List still work', async ({ page, network }) => {
  await start(page, 'alpha'); await pointAt(page, 'empty'); await page.keyboard.press('Escape'); await page.mouse.up()
  await expect.poll(() => cards(page, 'todo')).toEqual(['alpha', 'beta', 'gamma'])
  await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
  await start(page, 'alpha'); await page.mouse.move(1390, 850, { steps: 10 }); await page.mouse.up()
  await expect.poll(() => cards(page, 'todo')).toEqual(['alpha', 'beta', 'gamma'])
  // The release may emit a trailing click without a new pointerdown. A locator
  // click would start a fresh gesture and could legitimately open Card details.
  await page.locator(`[data-card-id="${cardIds.alpha}"]`).dispatchEvent('click')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
  expect(network.writes).toEqual([])
  await expect(page.getByText('Vị trí thẻ chưa lưu lên máy chủ.', { exact: true })).toHaveCount(0)
  const column = page.locator('section').first()
  // dnd-kit's mouse sensor defers its document click-listener cleanup by 50ms.
  // Use a deliberate press/release, as in the navigation/detail tests, so that
  // this new action cannot be mistaken for the release click being suppressed.
  await column.getByRole('button', { name: 'Thêm thẻ', exact: true }).click({ delay: 100 })
  const input = column.getByRole('textbox', { name: 'Tiêu đề thẻ công việc', exact: true })
  await expect(input).toBeVisible()
  await expect(input).toBeFocused()
  await input.fill('New synthetic card'); await input.press('Enter')
  await expect(column.getByText('New synthetic card', { exact: true })).toBeVisible()
  await expect(input).toBeFocused()
  await input.press('Escape')
  await column.getByRole('heading', { name: /^Cần làm\s*\(/ }).click()
  const listInput = column.getByRole('textbox', { name: 'Đổi tên danh sách' })
  await listInput.fill('Renamed synthetic List'); await listInput.press('Enter')
  await expect(column.getByRole('heading', { name: 'Renamed synthetic List' })).toBeVisible()
  expect(network.writes).toEqual([
    `POST /api/boards/synthetic-board/lists/${listIds.todo}/cards`,
    `PATCH /api/boards/synthetic-board/lists/${listIds.todo}`,
  ])
  await page.setViewportSize({ width: 1400, height: 400 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.mouse.wheel(0, 500)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
})

test('focusing an editor during a drag permanently cancels that gesture', async ({ page }) => {
  const column = page.locator('section').first()
  await column.getByRole('button', { name: 'Thêm thẻ', exact: true }).click()
  const input = column.getByRole('textbox')
  await input.fill('Draft remains')
  await start(page, 'alpha'); await pointAt(page, 'empty')
  await expect(page.locator(`[data-drop-placeholder="${listIds.empty}:0"]`)).toBeVisible()
  await input.focus()
  await pointAt(page, 'doing'); await page.mouse.up()
  await expect.poll(() => cards(page, 'todo')).toEqual(['alpha', 'beta', 'gamma'])
  await expect.poll(() => cards(page, 'empty')).toEqual([])
  await expect(input).toHaveValue('Draft remains')
  await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
})

test('keyboard reorders, crosses Lists, reaches empty List and cancels', async ({ page, network }) => {
  let surface = page.getByRole('listitem', { name: `Di chuyển thẻ ${cardTitles.alpha}` })
  await surface.focus(); await page.keyboard.press('Space'); await page.keyboard.press('ArrowDown')
  await expect(page.locator(`[data-drop-placeholder="${listIds.todo}:1"]`)).toBeVisible()
  await page.keyboard.press('Space')
  await expect.poll(() => cards(page, 'todo')).toEqual(['beta', 'alpha', 'gamma'])
  await expect(page.getByRole('listitem', { name: `Di chuyển thẻ ${cardTitles.alpha}` })).toBeFocused()
  surface = page.getByRole('listitem', { name: `Di chuyển thẻ ${cardTitles.alpha}` })
  await surface.focus(); await page.keyboard.press('Space'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight')
  await expect(page.locator(`[data-drop-placeholder="${listIds.empty}:0"]`)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect.poll(() => cards(page, 'empty')).toEqual(['alpha'])
  surface = page.getByRole('listitem', { name: `Di chuyển thẻ ${cardTitles.alpha}` })
  await surface.focus(); await page.keyboard.press('Space'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Escape')
  await expect.poll(() => cards(page, 'empty')).toEqual(['alpha'])
  expect(network.writes).toEqual([`PATCH /api/cards/${cardIds.alpha}/move`, `PATCH /api/cards/${cardIds.alpha}/move`])
})

test('Admin/Member can drag; loaded Observer, missing and invalid roles override cached Admin', async ({ page, network }) => {
  await network.open('Admin')
  await start(page, 'alpha'); await pointAt(page, 'empty'); await page.mouse.up()
  await expect.poll(() => cards(page, 'empty')).toEqual(['alpha'])
  for (const role of ['Observer', null, 'OWNER']) {
    await network.open(role)
    await expect(page.getByText(cardTitles.alpha, { exact: true })).toBeVisible()
    await expect(page.getByRole('listitem', { name: /^Di chuyển thẻ/ })).toHaveCount(0)
    await expect.poll(() => cards(page, 'todo')).toEqual(['alpha', 'beta', 'gamma'])
  }
  expect(network.writes).toEqual([`PATCH /api/cards/${cardIds.alpha}/move`])
})

test('touch long press on the Card moves it; ordinary swipes still scroll', async ({ page, context }) => {
  const client = await context.newCDPSession(page)
  const surface = page.getByRole('listitem', { name: `Di chuyển thẻ ${cardTitles.alpha}` })
  const source = (await surface.locator('[data-card-title]').boundingBox())!
  const destination = (await page.locator(`[data-card-list="${listIds.empty}"]`).boundingBox())!
  const startX = source.x + source.width / 2, startY = source.y + source.height / 2
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: startX, y: startY }] })
  await expect(surface).toHaveAttribute('data-dragging', 'true')
  for (let step = 1; step <= 12; step++) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
      x: startX + (destination.x + destination.width / 2 - startX) * step / 12,
      y: startY + (destination.y + destination.height / 2 - startY) * step / 12,
    }] })
  }
  await expect(page.locator(`[data-drop-placeholder="${listIds.empty}:0"]`)).toBeVisible()
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => cards(page, 'empty')).toEqual(['alpha'])
  expect(await page.locator(`[data-card-id="${cardIds.alpha}"]`).evaluate(element => getComputedStyle(element).touchAction)).toBe('auto')
  await page.setViewportSize({ width: 1400, height: 300 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.locator(`[data-card-id="${cardIds.alpha}"]`).scrollIntoViewIfNeeded()
  const { beforeScroll, direction } = await page.evaluate(() => ({
    beforeScroll: scrollY,
    direction: scrollY > 30 ? 1 : -1,
  }))
  const content = (await page.locator(`[data-card-id="${cardIds.alpha}"]`).boundingBox())!
  const x = content.x + content.width - 30, y = content.y + content.height / 2
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (let step = 1; step <= 10; step++) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + direction * step * 12 }] })
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(async () => (beforeScroll - await page.evaluate(() => scrollY)) * direction).toBeGreaterThan(0)
  await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
  await expect.poll(() => cards(page, 'empty')).toEqual(['alpha'])
})

test('title clicks and movement under 8px do not drag; trailing drag clicks do not open/edit a Card', async ({ page, network }) => {
  const region = page.getByRole('region', { name: 'Các danh sách của bảng Dự án FlowBoard' })
  // Counters retain the original DnD propagation assertions alongside real details.
  await region.evaluate(element => {
    element.setAttribute('data-detail-clicks', '0'); element.setAttribute('data-edit-clicks', '0')
    for (const [eventName, counter] of [['click', 'data-detail-clicks'], ['dblclick', 'data-edit-clicks']]) {
      element.addEventListener(eventName, event => {
        if ((event.target as Element).closest('[data-card-id]')) element.setAttribute(counter, String(Number(element.getAttribute(counter)) + 1))
      })
    }
  })
  const title = page.locator(`[data-card-id="${cardIds.alpha}"] [data-card-title]`)
  await title.click()
  await expect(region).toHaveAttribute('data-detail-clicks', '1')
  await expect(page.getByRole('dialog')).toHaveAccessibleName(`Chi tiết thẻ: ${cardTitles.alpha}`)
  await page.keyboard.press('Escape')
  const rect = (await title.boundingBox())!
  await page.mouse.move(rect.x + 5, rect.y + 5); await page.mouse.down()
  await page.mouse.move(rect.x + 9, rect.y + 5); await page.mouse.up()
  await expect(region).toHaveAttribute('data-detail-clicks', '2')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
  await expect(page.getByText('Vị trí thẻ chưa lưu lên máy chủ.')).toHaveCount(0)
  await start(page, 'alpha'); await pointAt(page, 'empty'); await page.mouse.up()
  await expect.poll(() => cards(page, 'empty')).toEqual(['alpha'])
  await page.locator(`[data-card-id="${cardIds.alpha}"]`).dispatchEvent('click')
  await page.locator(`[data-card-id="${cardIds.alpha}"]`).dispatchEvent('dblclick')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(region).toHaveAttribute('data-detail-clicks', '2')
  await expect(region).toHaveAttribute('data-edit-clicks', '0')
  // A fresh pointer gesture must remain usable after the drop.
  await title.click({ delay: 100 })
  await expect(region).toHaveAttribute('data-detail-clicks', '3')
  await expect(page.getByRole('dialog')).toHaveAccessibleName(`Chi tiết thẻ: ${cardTitles.alpha}`)
  expect(network.writes).toEqual([`PATCH /api/cards/${cardIds.alpha}/move`])
})

test('nested controls/custom regions never start a drag, including keyboard and touch hold', async ({ page, context, network }) => {
  // The real inline editor belongs to PBI-023; insert synthetic descendants into
  // the real Card to exercise its delegation boundary without implementing it.
  await page.locator(`[data-card-id="${cardIds.alpha}"]`).evaluate(element => {
    const controls = document.createElement('div')
    controls.innerHTML = '<button type="button">Synthetic action</button><input aria-label="Synthetic input" /><textarea aria-label="Synthetic textarea"></textarea><a href="#synthetic">Synthetic link</a><div contenteditable="true">Synthetic editable</div><div data-drag-interactive><span>Synthetic custom region</span></div>'
    element.append(controls)
  })
  for (const control of [page.getByRole('button', { name: 'Synthetic action' }),
    page.getByRole('link', { name: 'Synthetic link', exact: true }).first(),
    page.locator('[contenteditable="true"]'), page.getByText('Synthetic custom region', { exact: true })]) {
    const rect = (await control.boundingBox())!
    await page.mouse.move(rect.x + 5, rect.y + 5); await page.mouse.down()
    await page.mouse.move(rect.x + 30, rect.y + 20, { steps: 4 })
    await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
    await page.mouse.up()
  }
  const input = page.getByRole('textbox', { name: 'Synthetic input' })
  await input.fill('Draft value'); await input.press('Space'); await input.press('ArrowDown')
  await expect(input).toHaveValue('Draft value ')
  const textarea = page.getByRole('textbox', { name: 'Synthetic textarea' })
  await textarea.fill('Textarea draft'); await textarea.press('Enter')
  await expect(textarea).toHaveValue('Textarea draft\n')
  const client = await context.newCDPSession(page)
  const rect = (await input.boundingBox())!
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x + 5, y: rect.y + 5 }] })
  // Deliberately hold longer than the 250ms activation delay on an excluded input.
  await page.waitForTimeout(300)
  await expect(page.locator(`[data-card-id="${cardIds.alpha}"]`)).toHaveAttribute('data-dragging', 'false')
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
  await expect.poll(() => cards(page, 'todo')).toEqual(['alpha', 'beta', 'gamma'])
  expect(network.writes).toEqual([])
})
