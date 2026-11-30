import { expect, test, type Page } from '@playwright/test'
import { cardIds, cardTitles, setupMainApp } from './main-app'

const sampleFile = {
  id: '00000000-0000-4000-8000-000000000100', cardId: cardIds.alpha, filename: 'Tai-lieu-gia-lap.pdf',
  mimeType: 'application/pdf', sizeBytes: 1024, isImage: false, isCover: false,
  uploadedBy: { id: null, name: 'Synthetic Actor' }, createdAt: '2026-11-11T10:00:00.000Z',
}

async function openMockWorkspace(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('flowboard-auth-storage-mock', JSON.stringify({ version: 0, state: {
      user: { id: 'mock-user-1', name: 'Người dùng thử', email: 'viewer@example.invalid', isEmailVerified: true },
      token: 'synthetic-demo-session', isAuthenticated: true,
    } }))
  })
  await page.goto('/?data=mock')
  await expect(page.getByRole('heading', { name: 'Không gian làm việc', exact: true })).toBeVisible()
}

test('the comment composer appears while attachments load without showing an empty section', async ({ page }) => {
  const fixture = await setupMainApp(page)
  let release!: () => void
  const delay = new Promise<void>(resolve => { release = resolve })
  await page.route(`**/api/cards/${cardIds.alpha}/attachments`, async route => {
    await delay
    await route.fulfill({ json: { data: {
      cardId: cardIds.alpha, coverAttachment: null, attachments: [sampleFile],
    } } })
  })
  try {
    await page.locator(`[data-card-id="${cardIds.alpha}"] [data-card-title]`).click()
    const dialog = page.getByRole('dialog', { name: `Chi tiết thẻ: ${cardTitles.alpha}` })
    await expect(dialog.getByRole('combobox', { name: 'Viết bình luận', exact: true })).toBeVisible()
    const files = dialog.getByRole('region', { name: 'Tệp đính kèm' })
    await expect(files).toHaveCount(0)
    release()
    await expect(files.getByText('Tai-lieu-gia-lap.pdf')).toBeVisible()
    expect(fixture.unexpected).toEqual([])
  } finally {
    release()
  }
})

test('deleting a cached attachment does not wait for the background refresh', async ({ page }) => {
  const fixture = await setupMainApp(page)
  let finishRefresh!: () => void
  const refresh = new Promise<void>(resolve => { finishRefresh = resolve })
  let holdRefresh = false
  let refreshStarted = false
  let deleted = false
  const path = `**/api/cards/${cardIds.alpha}/attachments`
  await page.route(path, async route => {
    const response = { data: { cardId: cardIds.alpha, coverAttachment: null, attachments: deleted ? [] : [sampleFile] } }
    if (holdRefresh && !deleted) {
      refreshStarted = true
      await refresh
    }
    await route.fulfill({ json: response })
  })
  await page.route(`${path}/${sampleFile.id}`, async route => {
    expect(route.request().method()).toBe('DELETE')
    deleted = true
    await route.fulfill({ json: { data: null } })
  })
  try {
    const card = page.locator(`[data-card-id="${cardIds.alpha}"] [data-card-title]`)
    const detail = page.getByRole('dialog', { name: `Chi tiết thẻ: ${cardTitles.alpha}` })
    await card.click()
    await expect(detail.getByText(sampleFile.filename)).toBeVisible()
    await detail.getByRole('button', { name: 'Đóng cửa sổ' }).click()
    holdRefresh = true
    await card.click()
    await expect.poll(() => refreshStarted).toBe(true)
    await detail.getByRole('button', { name: `Tùy chọn cho ${sampleFile.filename}` }).click()
    await detail.getByRole('menuitem', { name: `Xóa ${sampleFile.filename}` }).click()
    await detail.getByRole('button', { name: 'Xác nhận xóa' }).click()
    await expect(detail.getByText(sampleFile.filename)).toHaveCount(0)
    expect(deleted).toBe(true)
    finishRefresh()
    expect(fixture.unexpected).toEqual([])
  } finally {
    finishRefresh()
  }
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`Kanban drop keeps layout stable and respects ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await openMockWorkspace(page)
    await page.getByRole('combobox', { name: 'Tìm kiếm toàn hệ thống' }).fill('FlowBoard MVP')
    await page.getByRole('option', { name: 'FlowBoard MVP', exact: true }).click()
    const list = page.locator('[data-card-list="mvp-todo"]')
    const first = list.locator('[data-card-id="mvp-c1"]')
    const second = list.locator('[data-card-id="mvp-c2"]')
    await expect(second).toBeVisible()
    await page.evaluate(() => {
      const animate = Element.prototype.animate
      Element.prototype.animate = function (...args) {
        if (this.hasAttribute('data-card-id')) document.documentElement.dataset.cardAnimated = 'true'
        return animate.apply(this, args)
      }
    })
    const before = (await first.boundingBox())!
    const from = (await second.boundingBox())!
    const x = from.x + from.width / 2
    const y = from.y + from.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 14, y, { steps: 4 })
    await page.mouse.move(x, before.y + 2, { steps: 12 })
    await expect(list.locator('[data-drop-placeholder="mvp-todo:0"]')).toBeVisible()
    expect(await first.boundingBox()).toEqual(before)
    await page.mouse.up()
    await expect(list.locator('[data-card-id]').first()).toHaveAttribute('data-card-id', 'mvp-c2')
    if (reducedMotion === 'reduce') await expect(page.locator('html')).not.toHaveAttribute('data-card-animated')
    else await expect(page.locator('html')).toHaveAttribute('data-card-animated', 'true')
    await second.focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('[data-drop-placeholder="mvp-doing:0"]')).toBeVisible()
    await page.keyboard.press('Space')
    const moved = page.locator('[data-card-list="mvp-doing"] [data-card-id="mvp-c2"]')
    await expect(moved).toBeFocused()
  })
}

test('search results align with the field and the account controls stay in place on a direct board', async ({ page }) => {
  await openMockWorkspace(page)
  const input = page.getByRole('combobox', { name: 'Tìm kiếm toàn hệ thống' })
  const frame = page.locator('.search-input-wrap')
  const before = (await frame.boundingBox())!
  await input.fill('FlowBoard MVP')
  const option = page.getByRole('option', { name: 'FlowBoard MVP', exact: true })
  await expect(option).toBeVisible()
  const results = (await page.locator('.search-dropdown').boundingBox())!
  expect(Math.abs(results.x - before.x)).toBeLessThan(2)
  expect(Math.abs(results.width - before.width)).toBeLessThan(2)
  expect(results.y).toBeGreaterThan(before.y + before.height)
  await option.click()
  await expect(page.getByRole('heading', { name: 'FlowBoard MVP', exact: true })).toBeVisible()
  expect(Math.abs((await frame.boundingBox())!.x - before.x)).toBeLessThan(2)
  const directPath = new URL(page.url()).pathname
  await page.getByRole('button', { name: 'Xem hồ sơ cá nhân' }).click()
  await expect(page.getByRole('heading', { name: 'Hồ sơ cá nhân', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Quay lại Bảng làm việc' }).click()
  await expect(page.getByRole('heading', { name: 'FlowBoard MVP', exact: true })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe(directPath)
})

test('the card timeline scrolls below the composer and a cross-board copy can keep comments', async ({ page }) => {
  await openMockWorkspace(page)
  const search = page.getByRole('combobox', { name: 'Tìm kiếm toàn hệ thống' })
  await search.fill('Thiết kế giao diện Đăng nhập')
  await page.getByRole('option', { name: /Thiết kế giao diện Đăng nhập/ }).click()
  const dialog = page.getByRole('dialog', { name: /Chi tiết thẻ/ })
  const composer = dialog.getByRole('combobox', { name: 'Viết bình luận', exact: true })
  const content = Array.from({ length: 34 }, (_, index) => `Dòng kiểm tra ${index + 1}`).join('\n')
  await composer.fill(content)
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await dialog.getByRole('button', { name: 'Hiện chi tiết' }).click()
  const timeline = dialog.getByRole('region', { name: 'Nhật ký hoạt động', exact: true })
  await expect(timeline.getByText('Dòng kiểm tra 34', { exact: false })).toBeVisible()
  const before = (await composer.boundingBox())!
  const scroll = await timeline.evaluate(element => { element.scrollTop = element.scrollHeight; return element.scrollTop })
  expect(scroll).toBeGreaterThan(0)
  expect((await composer.boundingBox())!.y).toBe(before.y)

  await dialog.getByRole('button', { name: 'Thêm thao tác cho thẻ' }).click()
  await dialog.getByRole('button', { name: 'Sao chép', exact: true }).click()
  const copy = page.getByRole('dialog', { name: 'Sao chép thẻ' })
  await copy.getByRole('textbox', { name: 'Tên thẻ' }).fill('Bản sao kiểm tra')
  await copy.getByRole('checkbox', { name: 'Giữ bình luận' }).check()
  await copy.getByLabel('Bảng đích').selectOption({ label: 'Kế hoạch Sprint 2' })
  await copy.getByLabel('Danh sách đích').selectOption({ label: 'Backlog' })
  await copy.getByLabel('Vị trí').selectOption({ label: '1' })
  await copy.getByRole('button', { name: 'Tạo bản sao' }).click()
  await expect(dialog.getByText(/Đã sao chép thẻ tới/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Đóng cửa sổ' }).click()
  await search.fill('Bản sao kiểm tra')
  await page.getByRole('option', { name: /Bản sao kiểm tra/ }).click()
  const copiedComment = page.getByRole('dialog', { name: 'Chi tiết thẻ: Bản sao kiểm tra' }).getByText('Dòng kiểm tra 34', { exact: false })
  await expect(copiedComment).toBeVisible()
  await page.setViewportSize({ width: 390, height: 740 })
  await copiedComment.scrollIntoViewIfNeeded()
  await expect(copiedComment).toBeInViewport()
})

test('the horizontal toolbar applies a cover color and the card retains it after reload', async ({ page }) => {
  await openMockWorkspace(page)
  const cardTitle = 'Thiết kế giao diện Đăng nhập'
  await page.getByRole('combobox', { name: 'Tìm kiếm toàn hệ thống' }).fill(cardTitle)
  await page.getByRole('option', { name: /Thiết kế giao diện Đăng nhập/ }).click()
  const detail = page.getByRole('dialog', { name: `Chi tiết thẻ: ${cardTitle}` })
  const toolbar = detail.getByRole('complementary', { name: 'Thêm vào thẻ' })
  const first = await toolbar.getByRole('button', { name: 'Mở danh sách thành viên' }).boundingBox()
  const second = await toolbar.getByRole('button', { name: 'Nhãn' }).boundingBox()
  expect(first?.y).toBe(second?.y)
  expect(await toolbar.getByRole('button', { name: 'Sao chép' }).count()).toBe(0)
  await toolbar.getByRole('button', { name: 'Ảnh bìa' }).click()
  const picker = detail.getByRole('dialog', { name: 'Ảnh bìa' })
  const swatch = picker.getByRole('button', { name: 'Xanh dương' })
  await swatch.click()
  await expect(swatch).toHaveAttribute('aria-pressed', 'true')
  const banner = detail.getByRole('img', { name: `Bìa màu: ${cardTitle}` })
  await expect(banner).toHaveCSS('background-color', 'rgb(66, 113, 186)')
  await page.reload()
  await expect(banner).toHaveCSS('background-color', 'rgb(66, 113, 186)')
})

test('the label palette and List toolbar keep the same label color as the card', async ({ page }) => {
  await openMockWorkspace(page)
  const cardTitle = 'Thiết kế giao diện Đăng nhập'
  await page.getByRole('combobox', { name: 'Tìm kiếm toàn hệ thống' }).fill(cardTitle)
  await page.getByRole('option', { name: /Thiết kế giao diện Đăng nhập/ }).click()
  const detail = page.getByRole('dialog', { name: `Chi tiết thẻ: ${cardTitle}` })
  await detail.getByRole('complementary', { name: 'Thêm vào thẻ' }).getByRole('button', { name: 'Nhãn' }).click()
  await detail.getByRole('button', { name: 'Tạo nhãn mới' }).click()
  await detail.getByRole('textbox', { name: 'Tên nhãn' }).fill('Màu kiểm tra')
  await expect(detail.getByRole('radio')).toHaveCount(30)
  await detail.getByRole('radio', { name: 'Xanh ngọc đậm' }).check()
  await detail.getByRole('button', { name: 'Tạo', exact: true }).click()
  await detail.getByRole('checkbox', { name: 'Màu kiểm tra' }).check()
  await detail.getByRole('button', { name: 'Đóng cửa sổ' }).click()
  const color = 'rgb(32, 106, 131)'
  await expect(page.locator('[data-label-color="sky-dark"]')).toHaveCSS('background-color', color)
  await page.getByRole('tab', { name: 'Danh sách', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Nhóm theo' })).toHaveCount(0)
  await expect(page.locator('.list-view-count').first()).toContainText(/\d+ danh sách.*\d+ thẻ/)
  await expect(page.locator('[data-label-color="sky-dark"]')).toHaveCSS('background-color', color)
  await page.getByRole('button', { name: 'Thu gọn tất cả' }).click()
  await expect(page.locator('[data-label-color="sky-dark"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Mở rộng tất cả' }).click()
  await expect(page.locator('[data-label-color="sky-dark"]')).toHaveCSS('background-color', color)
  await page.getByRole('tab', { name: 'Bảng dữ liệu', exact: true }).click()
  await expect(page.getByRole('table').locator('[data-label-color="sky-dark"]')).toHaveCSS('background-color', color)
})
