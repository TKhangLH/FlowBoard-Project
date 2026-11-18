import { expect, test } from '@playwright/test'

test('reset then login handles the BE 042 success envelope and sends the new access token', async ({ page }) => {
  const syntheticPassword = 'Synthetic-Only42!'
  const unexpected: string[] = []
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/auth/reset-password' && request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({ token: 'synthetic-token', password: syntheticPassword, confirmPassword: syntheticPassword })
      return route.fulfill({ json: { data: null, message: 'Mật khẩu của bạn đã được đặt lại thành công. Vui lòng đăng nhập.' } })
    }
    if (path === '/api/auth/login' && request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({ email: 'qa042@example.invalid', password: syntheticPassword })
      return route.fulfill({ json: { data: {
        user: { id: 'synthetic-user', email: 'qa042@example.invalid', name: 'Synthetic QA', isEmailVerified: true },
        accessToken: 'synthetic-new-access',
      } } })
    }
    if (path === '/api/workspaces' && request.method() === 'GET') {
      expect(request.headers().authorization).toBe('Bearer synthetic-new-access')
      return route.fulfill({ json: { data: [] } })
    }
    unexpected.push(`${request.method()} ${path}`)
    return route.fulfill({ status: 503, json: { message: 'Unexpected synthetic test request' } })
  })

  await page.goto('/reset-password?token=synthetic-token')
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill(syntheticPassword)
  await page.getByLabel('Xác nhận mật khẩu mới', { exact: true }).fill(syntheticPassword)
  await page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email', { exact: true }).fill('qa042@example.invalid')
  await page.getByLabel('Mật khẩu', { exact: true }).fill(syntheticPassword)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Không gian làm việc', exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic QA', { exact: true })).toBeVisible()
  await expect(page.getByText('Chưa có Không gian làm việc nào', { exact: true })).toBeVisible()
  expect(unexpected).toEqual([])
})
