import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { cardIds, cardTitles, setupMainApp } from './main-app'

const source = '# Mô tả gốc\n\nTiếng Việt.'
const draft = '    # Code thụt đầu dòng  \n\n```ts\n  const value = 1;  \n```\n\n- [x] Đã làm\n- [ ] Chưa làm\n\n[Link ngoài](//outside.example/docs)'

// Only the synthetic board created by setupMainApp is read or updated here.
async function prepareDescription(page: Page, description: string) {
  await page.evaluate(async ({ value, targetCardId }) => {
    const modulePath = '/src/features/boards/stores/useBoardStore.ts'
    const { useBoardStore } = await import(modulePath)
    const board = useBoardStore.getState().getBoardById('synthetic-board')
    useBoardStore.setState({ boards: [{ ...board, lists: board.lists.map((list: { cards: { id: string }[] }) => ({
      ...list, cards: list.cards.map(card => card.id === targetCardId ? { ...card, description: value } : card),
    })) }] })
  }, { value: description, targetCardId: cardIds.alpha })
}

test('keyboard opening, native focus trap, Escape and draft isolation without persistence', async ({ page }) => {
  const network = await setupMainApp(page)
  await prepareDescription(page, source)
  const before = await page.evaluate(() => localStorage.getItem('flowboard-boards-storage-api'))
  const requests: string[] = []
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url()) })
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Object.defineProperty(Storage.prototype, 'setItem', { configurable: true, value: function (this: Storage, key: string, value: string) {
      document.documentElement.setAttribute('data-synthetic-cache-writes', 'true')
      original.call(this, key, value)
    } })
  })

  const trigger = page.getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` })
  await trigger.focus(); await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: cardTitles.alpha, exact: true })
  const close = dialog.getByRole('button', { name: 'Đóng chi tiết thẻ' })
  await expect(dialog).toBeVisible(); await expect(close).toBeFocused()
  // Native dialog wraps backwards from the first control to the last one.
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'Hủy chỉnh sửa' })).toBeFocused()
  await page.keyboard.press('Tab'); await expect(close).toBeFocused()
  await dialog.getByRole('tab', { name: 'Edit', exact: true }).click()
  const input = dialog.getByRole('textbox', { name: 'Mô tả Markdown' })
  await expect(input).toHaveValue(source)
  await input.fill(draft)
  await input.press('Space'); await input.press('Enter'); await input.press('Backspace'); await input.press('Backspace')
  await expect(input).toHaveValue(draft)
  await expect(page.locator('[data-drop-placeholder]')).toHaveCount(0)
  await dialog.getByRole('tab', { name: 'Preview', exact: true }).click()
  await expect(dialog.getByRole('checkbox').first()).toBeDisabled()
  await expect(dialog.getByRole('link', { name: 'Link ngoài' })).toHaveAttribute('target', '_blank')
  await expect(dialog.getByRole('link', { name: 'Link ngoài' })).toHaveAttribute('rel', 'noopener noreferrer')
  await dialog.getByRole('tab', { name: 'Edit', exact: true }).click()
  await expect(input).toHaveValue(draft)
  await input.press('Escape'); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused()

  await trigger.press('Space'); await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: 'Edit', exact: true }).click(); await expect(input).toHaveValue(source)
  await input.fill('Bản nháp bị hủy')
  await dialog.getByRole('button', { name: 'Hủy chỉnh sửa' }).click()
  await expect(dialog.getByRole('heading', { name: 'Mô tả gốc' })).toBeVisible()
  await close.click()
  await page.getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.beta}` }).click()
  await expect(page.getByRole('dialog', { name: cardTitles.beta, exact: true })).toBeVisible()
  await expect(page.getByText('Chưa có dữ liệu mô tả cho thẻ này.', { exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Edit', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => localStorage.getItem('flowboard-boards-storage-api'))).toBe(before)
  await expect(page.locator('html')).not.toHaveAttribute('data-synthetic-cache-writes', 'true')
  expect(requests).toEqual([])
  expect(network.writes).toEqual([])
  expect(network.unexpected).toEqual([])
})

test('narrow modal keeps long code and tables inside scrolling regions in both themes', async ({ page }) => {
  const network = await setupMainApp(page)
  const table = `| ${Array.from({ length: 8 }, (_, i) => `Cột ${i}`).join(' | ')} |\n| ${Array(8).fill('---').join(' | ')} |\n| ${Array(8).fill('Dữ liệu giả').join(' | ')} |`
  await prepareDescription(page, `# Tiêu đề\n\n- Danh sách\n\n\`\`\`\n${'LongCode'.repeat(100)}\n\`\`\`\n\n${table}`)
  await page.setViewportSize({ width: 360, height: 640 })
  for (const light of [false, true]) {
    await page.evaluate(value => document.documentElement.classList.toggle('light', value), light)
    await page.getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
    const dialog = page.getByRole('dialog', { name: cardTitles.alpha, exact: true })
    const bounds = (await dialog.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(360)
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    for (const label of ['Khối mã trong mô tả thẻ', 'Bảng trong mô tả thẻ']) {
      const region = dialog.getByRole('region', { name: label })
      expect(await region.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
      expect(await region.evaluate(element => getComputedStyle(element).overflowX)).toBe('auto')
    }
    expect(await dialog.locator('.card-description h1').evaluate(element => getComputedStyle(element).fontSize)).not.toBe('16px')
    expect(await dialog.locator('.card-description ul').evaluate(element => getComputedStyle(element).listStyleType)).toBe('disc')
    await page.keyboard.press('Escape')
  }
  expect(network.writes).toEqual([])
  expect(network.unexpected).toEqual([])
})

test('revoking Member permission hides both Edit and its draft immediately', async ({ page }) => {
  const network = await setupMainApp(page)
  await prepareDescription(page, source)
  await page.getByRole('button', { name: `Mở chi tiết thẻ ${cardTitles.alpha}` }).click()
  await page.getByRole('tab', { name: 'Edit', exact: true }).click()
  await page.getByRole('textbox', { name: 'Mô tả Markdown' }).fill('Bản nháp chỉ trong giao diện')
  await page.evaluate(async () => {
    const modulePath = '/src/features/boards/stores/useBoardStore.ts'
    const { useBoardStore } = await import(modulePath)
    useBoardStore.setState({ boards: useBoardStore.getState().boards.map((board: { id: string }) =>
      board.id === 'synthetic-board' ? { ...board, role: 'Observer' } : board) })
  })
  const dialog = page.getByRole('dialog', { name: cardTitles.alpha, exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('textbox')).toHaveCount(0)
  await expect(dialog.getByRole('tab', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(dialog.getByText('Bản nháp chỉ trong giao diện')).toHaveCount(0)
  await expect(dialog.getByRole('heading', { name: 'Mô tả gốc' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Đóng chi tiết thẻ' })).toBeFocused()
  expect(network.writes).toEqual([])
  expect(network.unexpected).toEqual([])
})
