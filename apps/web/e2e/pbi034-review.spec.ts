import { expect, test } from '@playwright/test'
import { releaseFixture } from './pbi034.fixture'
import { cardIds, cardTitles, listIds } from './main-app'

test('review mobile DnD feedback, saved state, pointer move and Calendar event access', async ({ page }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  fixture.state.cards[0].dueDate = new Date().toISOString()
  await fixture.openBoard()
  const card = page.locator(`[data-card-id="${cardIds.alpha}"]`)
  const doing = page.locator(`[data-card-list="${listIds.doing}"]`)
  const observations: Record<string, unknown> = {}
  try {
    // The failed suite drops before checking the announced/visible destination.
    await card.focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Space')
    observations.rapid = { listId: fixture.state.cards[0].listId,
      moves: fixture.state.writes.filter(write => write.endsWith('/move')).length }
    // Diagnose a gesture without retrying the failing test or masking its status.
    await page.reload()
    await fixture.openBoard()
    await expect(card).toHaveCount(1)
    expect(fixture.state.cards).toHaveLength(1)
    if (fixture.state.cards[0].listId === listIds.todo) {
      await card.focus()
      await page.keyboard.press('Space')
      await page.keyboard.press('ArrowRight')
      await expect(page.locator(`[data-drop-placeholder="${listIds.doing}:0"]`)).toBeVisible()
      await page.keyboard.press('Space')
    }
    await expect(doing.locator(`[data-card-id="${cardIds.alpha}"]`)).toBeVisible()
    expect(fixture.state.cards[0].listId).toBe(listIds.doing)
    expect(fixture.state.writes.filter(write => write.endsWith('/move'))).toHaveLength(1)
    await page.reload()
    await fixture.openBoard()
    await expect(doing.locator(`[data-card-id="${cardIds.alpha}"]`)).toBeVisible()
    observations.saved = fixture.state.cards.map(({ id, listId, title }) => ({ id, listId, title }))
    // A real mouse gesture after scrolling both columns into the viewport.
    await page.locator(`[data-card-list="${listIds.todo}"]`).evaluate(element => {
      let parent = element.parentElement
      while (parent && !(parent.scrollWidth > parent.clientWidth && /auto|scroll/.test(getComputedStyle(parent).overflowX))) parent = parent.parentElement
      if (parent) parent.scrollLeft = 130
    })
    const source = await card.boundingBox()
    const target = await page.locator(`[data-card-list="${listIds.todo}"]`).boundingBox()
    expect(source).not.toBeNull(); expect(target).not.toBeNull()
    observations.pointerBounds = { source, target }
    await page.mouse.move(source!.x + 8, source!.y + 8)
    await page.mouse.down()
    await page.mouse.move(source!.x + 20, source!.y + 8, { steps: 3 })
    await expect(card).toHaveAttribute('data-dragging', 'true')
    await page.mouse.move(100, target!.y + 30, { steps: 15 })
    await expect(page.locator(`[data-drop-placeholder^="${listIds.todo}:"]`)).toBeVisible()
    await page.mouse.up()
    await expect(page.locator(`[data-card-list="${listIds.todo}"] [data-card-id="${cardIds.alpha}"]`)).toBeVisible()
    expect(fixture.state.cards[0].listId).toBe(listIds.todo)
    observations.pointer = { listId: fixture.state.cards[0].listId, cards: fixture.state.cards.length }
    await page.getByRole('tab', { name: 'Lịch', exact: true }).click()
    await expect(page.locator('.calendar-container')).toHaveAttribute('aria-busy', 'false')
    const title = page.locator('.fc-event-title').filter({ hasText: cardTitles.alpha }).first()
    observations.calendarTitle = await title.evaluate(element => {
      const rect = element.getBoundingClientRect()
      const event = element.closest('.fc-event')!
      return { text: element.textContent, width: rect.width, height: rect.height,
        eventText: event.textContent, eventWidth: event.getBoundingClientRect().width }
    })
    await page.screenshot({ path: info.outputPath('calendar.png'), fullPage: true })
    await title.locator('xpath=ancestor::*[contains(@class,"fc-event")][1]').click()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(page.getByRole('dialog')).toHaveAccessibleName(`Chi tiết thẻ: ${cardTitles.alpha}`)
    await page.getByRole('dialog').getByRole('button', { name: 'Đóng cửa sổ', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(fixture.state.unexpected).toEqual([])
  } finally {
    observations.final = { cards: fixture.state.cards, writes: fixture.state.writes, unexpected: fixture.state.unexpected }
    await info.attach('review-observations', { body: JSON.stringify(observations, null, 2), contentType: 'application/json' })
  }
})
