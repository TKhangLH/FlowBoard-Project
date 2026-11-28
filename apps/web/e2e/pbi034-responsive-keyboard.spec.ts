import { expect, test } from '@playwright/test'
import { releaseFixture } from './pbi034.fixture'
import { cardIds, cardTitles, listIds } from './main-app'

test('Calendar title and toolbar remain readable and usable without document overflow', async ({ page }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  fixture.state.cards[0].dueDate = new Date().toISOString()
  await fixture.openBoard()
  await page.getByRole('tab', { name: 'Lịch', exact: true }).click()
  await expect(page.locator('.calendar-container')).toHaveAttribute('aria-busy', 'false')
  const title = page.locator('.fc-event-title').filter({ hasText: cardTitles.alpha }).first()
  const geometry = await title.evaluate(element => {
    const measure = (node: Element) => {
      const rect = node.getBoundingClientRect(), css = getComputedStyle(node)
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        display: css.display, minWidth: css.minWidth, flexShrink: css.flexShrink, whiteSpace: css.whiteSpace,
        overflow: css.overflow, fontSize: css.fontSize, text: node.textContent }
    }
    return { viewport: innerWidth, document: document.documentElement.scrollWidth, title: measure(element),
      event: measure(element.closest('.fc-event')!), time: measure(element.closest('.fc-event')!.querySelector('.fc-event-time')!),
      toolbar: measure(document.querySelector('.fc-header-toolbar')!),
      controls: [...document.querySelectorAll('.fc-header-toolbar button')].map(measure) }
  })
  await info.attach('calendar-geometry', { body: JSON.stringify(geometry), contentType: 'application/json' })
  await page.screenshot({ path: info.outputPath('calendar-layout.png'), fullPage: true })
  await expect(title).toBeVisible()
  expect(geometry.title.width).toBeGreaterThan(20)
  expect(geometry.title.text).toBe(cardTitles.alpha)
  expect(geometry.time.text).toMatch(/\d{2}:\d{2}/)
  expect(geometry.document).toBeLessThanOrEqual(geometry.viewport)
  for (const control of geometry.controls) {
    expect(control.width).toBeGreaterThan(0)
    expect(control.x).toBeGreaterThanOrEqual(0)
    expect(control.x + control.width).toBeLessThanOrEqual(geometry.viewport)
  }
  const heading = page.locator('.fc-toolbar-title')
  const original = await heading.textContent()
  await page.locator('.fc-next-button').click()
  await expect(heading).not.toHaveText(original!)
  await page.locator('.fc-prev-button').click()
  await expect(heading).toHaveText(original!)
  for (const mode of ['Week', 'Day', 'Month']) {
    const button = page.locator(`.fc-dayGrid${mode}-button`)
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.calendar-container')).toHaveAttribute('aria-busy', 'false')
  }
  await expect(title).toBeVisible()
  expect(fixture.state.unexpected).toEqual([])
})

test('fast keyboard intent survives delayed PATCH, cancels safely, and rolls back API failure', async ({ page }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  await fixture.openBoard()
  const card = page.locator(`[data-card-id="${cardIds.alpha}"]`)
  const movePath = `**/api/cards/${cardIds.alpha}/move`
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const requests: string[] = []
  page.on('request', request => { if (request.url().endsWith(`/cards/${cardIds.alpha}/move`)) requests.push(request.postData()!) })
  const delay = async (route: import('@playwright/test').Route) => { await pending; await route.fallback() }
  await page.route(movePath, delay)
  try {
    await card.focus()
    await page.keyboard.press('Space'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space')
    await expect.poll(() => requests.length).toBe(1)
    await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${cardIds.alpha}"]`)).toBeVisible()
    await expect(card).toHaveCount(1)
    await expect(card).not.toHaveAttribute('tabindex', '0')
    // Pending disables the drag surface, while title editing remains usable.
    // Give this action an explicit focus target instead of assuming where the
    // drag library restores focus after the Card remounts in another List.
    await card.getByRole('button', { name: `Chỉnh sửa tiêu đề thẻ ${cardTitles.alpha}`, exact: true }).focus()
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space')
    expect(requests).toHaveLength(1)
    const pendingEditor = page.getByRole('textbox', { name: `Đổi tiêu đề thẻ ${cardTitles.alpha}`, exact: true })
    await expect(pendingEditor).toBeVisible()
    await pendingEditor.press('Escape')
    release()
    await expect(card).toHaveAttribute('tabindex', '0')
    await page.unroute(movePath, delay)
    expect(fixture.state.cards[0].listId).toBe(listIds.doing)
    await card.focus()
    await page.keyboard.press('Space'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Escape')
    expect(requests).toHaveLength(1)
    await card.focus()
    await page.keyboard.press('Space'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space')
    expect(requests).toHaveLength(1)
    await card.locator('[data-card-title]').dblclick()
    const editor = page.getByRole('textbox', { name: new RegExp(`Đổi tiêu đề thẻ ${cardTitles.alpha}`) })
    await expect(editor).toBeVisible()
    await editor.press('ArrowRight'); await editor.press('Space'); await editor.press('Escape')
    expect(requests).toHaveLength(1)
    await page.route(movePath, route => route.fulfill({ status: 409, json: { error: { message: 'Synthetic move conflict' } } }))
    await card.focus()
    await page.keyboard.press('Space'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Space')
    await expect.poll(() => requests.length).toBe(2)
    await expect(page.getByRole('alert').filter({ hasText: 'Không thể lưu vị trí thẻ' })).toBeVisible()
    await expect(page.locator(`[data-card-list="${listIds.doing}"] [data-card-id="${cardIds.alpha}"]`)).toBeVisible()
    expect(fixture.state.cards).toHaveLength(1)
    expect(fixture.state.cards[0].listId).toBe(listIds.doing)
    expect(requests).toHaveLength(2)
    expect(fixture.state.unexpected).toEqual([])
  } finally {
    release()
    await info.attach('keyboard-requests', { body: JSON.stringify({ requests, cards: fixture.state.cards }), contentType: 'application/json' })
  }
})
