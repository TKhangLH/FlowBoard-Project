import { expect, test } from '@playwright/test'
import { setupMainApp } from './main-app'

test('Table tab uses the open Board, five columns, truncation, keyboard full title and horizontal scrolling', async ({ page }) => {
  const network = await setupMainApp(page)
  const title = 'Đây là tiêu đề thẻ rất dài để kiểm tra Table View '.repeat(12)
  const requests: string[] = []
  await page.route('**/api/boards/*/table-view/preferences', route => route.fulfill({ json: { data: { hiddenColumns: [] } } }))
  await page.route('**/api/boards/*/cards?**', async route => {
    requests.push(new URL(route.request().url()).pathname + new URL(route.request().url()).search)
    await route.fulfill({ json: { data: { cards: [{
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title,
      listId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', listTitle: 'Cần làm', position: 'a0',
      dueDate: null, assignees: [], labels: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Ưu tiên', color: 'red' }],
    }], nextOffset: null } } })
  })
  await page.getByRole('tab', { name: 'Table View' }).click()
  const table = page.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText(['Tên thẻ', 'List', 'Người được gán', 'Hạn chót', 'Nhãn'])
  const text = page.getByTitle(title, { exact: true })
  await expect(text).toBeVisible()
  await page.mouse.move(0, 0)
  expect(await text.evaluate(element => {
    const css = getComputedStyle(element)
    return css.textOverflow === 'ellipsis' && css.whiteSpace === 'nowrap' && element.scrollWidth > element.clientWidth
  })).toBe(true)
  await text.focus()
  expect(await text.evaluate(element => getComputedStyle(element).whiteSpace)).toBe('normal')
  await expect(text).toHaveText(title)
  await expect(table.getByText('—', { exact: true })).toHaveCount(2)
  await expect(table.getByText('Ưu tiên')).toHaveCSS('background-color', 'rgb(254, 226, 226)')
  await page.setViewportSize({ width: 520, height: 800 })
  const scroll = page.getByRole('region', { name: /cuộn ngang/ })
  await expect(scroll).toBeVisible()
  expect(await scroll.evaluate(element => getComputedStyle(element).overflowX)).toBe('auto')
  expect(await scroll.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  await scroll.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => scroll.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
  expect(requests).toEqual(['/api/boards/synthetic-board/cards?limit=50&offset=0'])
  await page.getByRole('tab', { name: 'Kanban' }).click()
  await expect(table).toHaveCount(0)
  expect(network.unexpected).toEqual([])
})
