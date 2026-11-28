import { expect, test } from '@playwright/test'
import { releaseFixture } from './pbi034.fixture'

test('Calendar finishes loading without repeatedly requesting the same range on render', async ({ page }, info) => {
  const fixture = await releaseFixture(page, info.project.use.colorScheme ?? 'light')
  fixture.state.cards[0].dueDate = new Date().toISOString()
  await fixture.openBoard()
  const reads: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname === '/api/boards/synthetic-board/cards'
      && (url.searchParams.has('start') || url.searchParams.get('dueDateFilter') === 'no_due_date')) reads.push(url.search)
  })
  try {
    await page.getByRole('tab', { name: 'Lịch', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Calendar View', exact: true })).toHaveAttribute('aria-busy', 'false')
    // A bounded observation window catches render-driven requests after the
    // successful response; this does not change any assertion timeout.
    await page.waitForTimeout(250)
    expect(reads.length).toBeGreaterThanOrEqual(2)
    // StrictMode may mount twice, at most one range + unscheduled pair per mount.
    expect(reads.length).toBeLessThanOrEqual(4)
    await expect(page.getByRole('region', { name: 'Calendar View', exact: true })).toHaveAttribute('aria-busy', 'false')
    expect(fixture.state.unexpected).toEqual([])
  } finally {
    await info.attach('calendar-requests', { body: JSON.stringify({ count: reads.length, queries: reads }), contentType: 'application/json' })
  }
})
