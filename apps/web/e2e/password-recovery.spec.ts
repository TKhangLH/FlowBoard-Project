import { expect, test } from '@playwright/test'

test('login links to forgot password; email submission shows the neutral response', async ({ page }) => {
  await page.route('**/api/auth/forgot-password', async route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'member@example.test' })
    await route.fulfill({ status: 204 })
  })
  await page.goto('/login')
  await page.getByRole('link', { name: 'Quên mật khẩu?' }).click()
  await expect(page).toHaveURL(/\/forgot-password$/)
  await page.getByLabel('Email', { exact: true }).fill('member@example.test')
  await page.getByRole('button', { name: 'Gửi liên kết đặt lại mật khẩu' }).click()
  await expect(page.getByRole('status')).toContainText('Nếu email có trong hệ thống')
  await expect(page.getByRole('status')).toBeFocused()
  await page.getByRole('link', { name: 'Quay lại đăng nhập' }).click()
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
})

test('reset link works after a direct load and successful reset returns to login', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.route('**/api/auth/reset-password', async route => {
    expect(route.request().postDataJSON()).toEqual({
      token: 'synthetic-reset-token', password: 'Example-Password42!', confirmPassword: 'Example-Password42!',
    })
    await route.fulfill({ status: 204 })
  })
  await page.goto('/reset-password?token=synthetic-reset-token')
  await expect(page.getByRole('heading', { name: 'Đặt lại mật khẩu' })).toBeVisible()
  await expect(page).toHaveURL(/\/reset-password$/)
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Example-Password42!')
  await page.getByLabel('Xác nhận mật khẩu mới', { exact: true }).fill('Example-Password42!')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('status')).toContainText('Mật khẩu của bạn đã được đặt lại thành công')
  await expect(page.getByLabel('Mật khẩu mới', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
})

test('used reset link asks for a new one', async ({ page }) => {
  await page.route('**/api/auth/reset-password', route => route.fulfill({ status: 410 }))
  await page.goto('/reset-password?token=synthetic-used-token')
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Example-Password42!')
  await page.getByLabel('Xác nhận mật khẩu mới', { exact: true }).fill('Example-Password42!')
  await page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('đã hết hạn hoặc đã được sử dụng')
  await page.getByRole('link', { name: 'Yêu cầu liên kết mới' }).click()
  await expect(page.getByRole('heading', { name: 'Quên mật khẩu' })).toBeVisible()
})
