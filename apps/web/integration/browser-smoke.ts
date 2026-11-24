import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { expect } from 'vitest'
export async function verifyBrowser(base: string, seed: {
  boardId: string; workspaceId: string; cardId: string; token: string
  user: { id: string; name: string; email: string }
}, keyboard = false) {
  // Use a separate temporary profile, never the user's Chrome/Edge profile.
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const executablePath = existsSync(chrome) ? chrome : existsSync(edge) ? edge : undefined
  const browser = await chromium.launch({ headless: true, executablePath, chromiumSandbox: true })
  try {
    const context = await browser.newContext({ acceptDownloads: true })
    context.setDefaultTimeout(5000)
    await context.addInitScript(value => Object.defineProperty(window, '__PBI046_FIXTURE__', { value }), seed)
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message.replace(/https?:\/\/\S+/g, '[URL]')}`))
    await page.goto(`${base}/pbi046-check`)
    await page.getByText('Chưa có file đính kèm.').waitFor()
    const image = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 2; canvas.height = 2
      const drawing = canvas.getContext('2d')!
      drawing.fillStyle = '#2563eb'; drawing.fillRect(0, 0, 2, 2)
      return canvas.toDataURL('image/png').split(',')[1]
    })
    const bytes = Buffer.from(image, 'base64'), filename = 'browser-synthetic.png'
    await page.getByLabel('Chọn hoặc kéo thả một file (tối đa 10MB)').setInputFiles({ name: filename, mimeType: 'image/png', buffer: bytes })
    await page.getByText(filename, { exact: true }).waitFor()
    const preview = page.getByAltText(`Xem trước ${filename}`)
    await preview.waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('img')].every(image => image.complete && image.naturalWidth > 0))
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Tải xuống', exact: true }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toBe(filename)
    const path = await download.path()
    if (!path) throw new Error('Synthetic download did not complete')
    expect(await readFile(path)).toEqual(bytes)
    await page.getByRole('button', { name: 'Đặt làm ảnh bìa', exact: true }).click()
    const covers = page.getByAltText('Ảnh bìa: Synthetic cover')
    await covers.nth(1).waitFor()
    expect(await covers.count()).toBe(2)
    await page.waitForFunction(() => [...document.querySelectorAll('img')].every(image => image.complete && image.naturalWidth > 0))
    expect(await page.evaluate(() => JSON.stringify(localStorage).includes('/files/attachments/'))).toBe(false)
    if (keyboard) {
      for (const view of ['List', 'Kanban']) for (const key of ['Enter', 'Space']) {
        // A read-only fault creates the production fallback. After removing it,
        // the native button key action must obtain a fresh URL from the real BE.
        const endpoint = '**/attachments/*/url?download=false'
        await page.route(endpoint, route => route.fulfill({ status: 503, contentType: 'application/json',
          body: JSON.stringify({ code: 'STORAGE_UNAVAILABLE', message: 'Synthetic preview failure' }) }))
        await page.reload()
        const region = page.getByRole('region', { name: view, exact: true })
        const retry = region.getByRole('button', { name: 'Thử tải ảnh lại' })
        await retry.waitFor()
        await page.unroute(endpoint)
        const renewed = page.waitForResponse(response => response.url().includes('/url?download=false') && response.status() === 200)
          .catch(() => null)
        await retry.focus()
        await retry.press(key)
        expect(await page.getByLabel('Số lần mở chi tiết thẻ').textContent()).toBe('0')
        expect((await renewed)?.status()).toBe(200)
        const image = region.getByAltText('Ảnh bìa: Synthetic cover')
        await image.waitFor()
        await image.evaluate(element => {
          const image = element as HTMLImageElement
          return image.decode()
        })
        expect(await region.getByRole('button', { name: 'Thử tải ảnh lại' }).count()).toBe(0)
      }
    }
    await page.reload()
    await covers.nth(1).waitFor()
    expect(await covers.count()).toBe(2)
    await page.getByRole('button', { name: 'Gỡ ảnh bìa', exact: true }).click()
    await covers.first().waitFor({ state: 'detached' })
    expect(await page.getByRole('button', { name: `Xóa ${filename}`, exact: true }).count()).toBe(1)
    await page.getByRole('button', { name: 'Đặt làm ảnh bìa', exact: true }).click()
    await covers.nth(1).waitFor()
    await page.getByRole('button', { name: `Xóa ${filename}`, exact: true }).click()
    await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click()
    await page.getByText('Chưa có file đính kèm.').waitFor()
    expect(await covers.count()).toBe(0)
    expect(errors).toEqual([])
  } finally { await browser.close() }
}
