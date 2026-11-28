import { expect, test, type Page } from '@playwright/test'

async function loginDemo(page: Page) {
  await page.goto('/?data=mock')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('demo@flowboard.local')
  await page.getByRole('textbox', { name: 'Mật khẩu', exact: true }).fill('demo123')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Không gian làm việc', exact: true })).toBeVisible()
}

async function openFirstBoard(page: Page) {
  await page.getByRole('heading', { name: 'FlowBoard Demo' }).click()
  await expect(page.getByRole('heading', { name: 'FlowBoard Demo' })).toBeVisible()
  await page.getByText('FlowBoard MVP', { exact: true }).click()
  await expect(page.getByRole('tablist', { name: 'Chế độ xem Board' })).toBeVisible()
}

test('PBI-034 C01–C09 & D01–D03: lang=vi, Light/Dark persistence, Popover bounds & Responsive viewports', async ({ page }) => {
  // C01: Login page at 320x568 without horizontal overflow
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/?data=mock')
  expect(await page.locator('html').getAttribute('lang')).toBe('vi')
  const loginOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(loginOverflow).toBe(false)

  await loginDemo(page)

  // D01 & D02: Theme toggle + F5 persistence
  const initialIsLight = await page.evaluate(() => document.documentElement.classList.contains('light'))
  const themeBtn = page.getByRole('button', { name: /Chuyển sang chế độ sáng|Chuyển sang chế độ tối/i })
  await themeBtn.click()
  if (initialIsLight) {
    await expect(page.locator('html')).not.toHaveClass(/light/)
    expect(await page.evaluate(() => localStorage.getItem('fb-theme'))).toBe('dark')
    await page.reload()
    await expect(page.locator('html')).not.toHaveClass(/light/)
  } else {
    await expect(page.locator('html')).toHaveClass(/light/)
    expect(await page.evaluate(() => localStorage.getItem('fb-theme'))).toBe('light')
    await page.reload()
    await expect(page.locator('html')).toHaveClass(/light/)
  }
  await page.getByRole('button', { name: /Chuyển sang chế độ sáng|Chuyển sang chế độ tối/i }).click()

  // C02, C03, C05, C06: Header & NotificationPopover bounds across 320, 360, 375, 639, 640
  const bell = page.getByRole('button', { name: /Thông báo/i })
  await bell.click()
  const popover = page.getByRole('dialog', { name: 'Hộp thông báo' })
  await expect(popover).toBeVisible()

  for (const vp of [
    { width: 320, height: 568 },
    { width: 360, height: 640 },
    { width: 375, height: 667 },
    { width: 639, height: 800 },
    { width: 640, height: 800 },
    { width: 768, height: 1024 },
  ]) {
    await page.setViewportSize(vp)
    const box = await popover.boundingBox()
    expect(box, `Popover visible at ${vp.width}px`).not.toBeNull()
    expect(box!.x, `Popover left >= 0 at ${vp.width}px`).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width, `Popover right <= ${vp.width}`).toBeLessThanOrEqual(vp.width)
  }

  // C04: Notifications page at 390x844
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /Xem tất cả thông báo/i }).click()
  await expect(page.getByRole('heading', { name: 'Trung tâm thông báo' })).toBeVisible()
  const notifOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(notifOverflow).toBe(false)
  await page.getByRole('button', { name: /Quay lại/i }).click()
  await expect(page.getByRole('heading', { name: 'Không gian làm việc', exact: true })).toBeVisible()

  // B10 & C07 & C08: Board views (Kanban, Table at 768px, Calendar at 1440px)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openFirstBoard(page)

  await page.setViewportSize({ width: 768, height: 1024 })
  await page.getByRole('tab', { name: 'Bảng dữ liệu' }).click()
  const scrollRegion = page.getByRole('region', { name: /cuộn ngang/i })
  await expect(scrollRegion).toBeVisible()
  expect(await scrollRegion.evaluate(el => getComputedStyle(el).overflowX)).toBe('auto')

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('tab', { name: 'Lịch' }).dispatchEvent('click')
  await expect(page.getByRole('region', { name: 'Chế độ xem Lịch' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Khu vực Chưa lên lịch' })).toBeVisible()
})
