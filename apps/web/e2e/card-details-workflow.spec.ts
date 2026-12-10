import { expect, test } from '@playwright/test'
import type { Page, WebSocketRoute } from '@playwright/test'
import { cardIds, cardTitles, setupMainApp } from './main-app'

const checklistId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
const date = '2026-01-01T00:00:00.000Z'
const coverBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9kAAAAASUVORK5CYII=', 'base64')

test('keeps the toolbar reachable and syncs checklist changes to a second browser session', async ({ browser }) => {
  test.setTimeout(60_000)
  const editor = await browser.newContext({ viewport: { width: 1400, height: 740 } })
  const reader = await browser.newContext()
  const first = await editor.newPage()
  const second = await reader.newPage()
  const cardPath = `/api/cards/${cardIds.alpha}`
  const cover = { id: '12345678-1234-4234-8234-123456789abc', cardId: cardIds.alpha, filename: 'cover.png',
    mimeType: 'image/png', sizeBytes: coverBytes.length, uploadedBy: { id: null, name: 'Test' }, createdAt: date,
    isImage: true, isCover: true }
  let currentCover: typeof cover | null = null
  const description = Array.from({ length: 18 }, (_, index) => `Nội dung kiểm thử ${index + 1}`).join('\n\n')
  const checklists = [{ id: checklistId, cardId: cardIds.alpha, title: 'Checklist ban đầu', position: 0, createdAt: date, updatedAt: date,
    items: [], totalItems: 0, completedItems: 0, progressPercentage: 0 }]
  const connections = new Map<Page, WebSocketRoute>()
  let readerChecklistReads = 0
  let readerArchiveReads = 0

  const broadcast = (sender: Page, resource: 'checklists' | 'attachments' = 'checklists') => {
    for (const [page, socket] of connections) {
      if (page !== sender) socket.send(JSON.stringify({ type: 'board:details_changed', boardId: 'synthetic-board',
        payload: { cardId: cardIds.alpha, resource } }))
    }
  }
  const open = async (page: Page, role: 'Member' | 'Observer') => {
    const app = await setupMainApp(page)
    await page.routeWebSocket('**/ws?**', socket => { connections.set(page, socket) })
    await page.route('**/fixture-cover.png', route => route.fulfill({ contentType: 'image/png', body: coverBytes }))
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname
      const method = route.request().method()
      if (page === second && path.endsWith('/archived')) readerArchiveReads += 1
      if (path === '/api/boards/synthetic-board/cards' && method === 'GET') {
        return route.fulfill({ json: { data: { cards: [{ id: cardIds.alpha, title: cardTitles.alpha, listId: '11111111-1111-4111-8111-111111111111',
          listTitle: 'Cần làm', position: 'aA', dueDate: null, assignees: [], labels: [], description, coverAttachment: currentCover }],
          lists: [{ id: '11111111-1111-4111-8111-111111111111', title: 'Cần làm', position: 0 }], nextOffset: null } } })
      }
      if (path === `${cardPath}/checklists` && method === 'GET') {
        if (page === second) readerChecklistReads += 1
        return route.fulfill({ json: { data: { cardId: cardIds.alpha, checklists } } })
      }
      if (path === `${cardPath}/attachments` && method === 'GET') {
        return route.fulfill({ json: { data: { attachments: [], coverAttachment: currentCover } } })
      }
      if (path === `${cardPath}/attachments/${cover.id}/url` && method === 'GET') {
        const url = new URL('/fixture-cover.png', route.request().url()).href
        return route.fulfill({ json: { data: { url, expiresIn: 300 } } })
      }
      if (path === `${cardPath}/cover` && method === 'POST') {
        currentCover = cover
        await route.fulfill({ status: 201, json: { data: cover } })
        broadcast(page, 'attachments')
        return
      }
      if (path === `${cardPath}/cover` && method === 'DELETE') {
        currentCover = null
        await route.fulfill({ json: { data: null } })
        broadcast(page, 'attachments')
        return
      }
      if (path === `/api/checklists/${checklistId}` && method === 'PATCH') {
        checklists[0].title = route.request().postDataJSON().title
        await route.fulfill({ json: { data: checklists[0] } })
        broadcast(page)
        return
      }
      if (path === `/api/checklists/${checklistId}` && method === 'DELETE') {
        checklists.pop()
        await route.fulfill({ json: { data: { success: true } } })
        broadcast(page)
        return
      }
      return route.fallback()
    })
    await app.open(role)
    await page.getByText(cardTitles.alpha, { exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Checklist ban đầu' })).toBeAttached()
    return page.getByRole('dialog', { name: /Chi tiết thẻ/ })
  }
  try {
    const card = await open(first, 'Member')
    const remote = await open(second, 'Observer')
    await expect.poll(() => connections.size).toBe(2)
    const initialArchiveReads = readerArchiveReads

    await card.getByRole('button', { name: 'Checklist', exact: true }).click()
    await card.getByRole('button', { name: 'Đính kèm', exact: true }).click()
    await expect(card.getByRole('button', { name: 'Chọn tệp' })).toBeInViewport()
    await expect(card.getByRole('button', { name: 'Checklist', exact: true })).toBeInViewport()
    await expect.poll(() => card.locator('.flow-modal__panel').evaluate(panel => panel.scrollTop)).toBe(0)
    await card.getByRole('button', { name: 'Checklist', exact: true }).click()
    await card.getByRole('button', { name: 'Hủy', exact: true }).click()

    await card.getByRole('button', { name: 'Ảnh bìa', exact: true }).click()
    const chooser = first.waitForEvent('filechooser')
    await card.getByRole('button', { name: 'Đính kèm ảnh' }).click()
    const imageChooser = await chooser
    expect(await imageChooser.element().getAttribute('accept')).toBe('image/png,image/jpeg')
    await imageChooser.setFiles({ name: cover.filename, mimeType: cover.mimeType, buffer: coverBytes })
    await expect(card.getByRole('dialog', { name: 'Ảnh bìa' })).toBeVisible()
    await expect(card.getByRole('img', { name: `Ảnh bìa: ${cardTitles.alpha}` })).toBeVisible()
    await expect(remote.getByRole('img', { name: `Ảnh bìa: ${cardTitles.alpha}` })).toBeVisible()
    await card.getByRole('button', { name: 'Gỡ ảnh bìa' }).click()
    await expect(card.getByRole('img', { name: `Ảnh bìa: ${cardTitles.alpha}` })).toHaveCount(0)
    await expect(remote.getByRole('img', { name: `Ảnh bìa: ${cardTitles.alpha}` })).toHaveCount(0)
    await card.getByRole('button', { name: 'Đóng popover' }).click()
    await expect(card.getByText(cover.filename, { exact: true })).toHaveCount(0)

    await expect(remote.getByRole('button', { name: 'Sửa checklist Checklist ban đầu' })).toBeDisabled()
    await card.getByRole('button', { name: 'Sửa checklist Checklist ban đầu' }).click()
    await card.getByLabel('Tiêu đề Checklist').fill('Checklist đồng bộ')
    await card.getByRole('button', { name: 'Lưu', exact: true }).click()
    await expect(remote.getByRole('heading', { name: 'Checklist đồng bộ' })).toBeAttached()
    await card.getByRole('button', { name: 'Xóa checklist Checklist đồng bộ' }).click()
    await card.getByRole('button', { name: 'Xác nhận xóa' }).click()
    await expect(remote.getByRole('heading', { name: 'Checklist đồng bộ' })).toHaveCount(0)
    expect(readerChecklistReads).toBe(3)
    expect(readerArchiveReads).toBe(initialArchiveReads)
  } finally {
    await Promise.all([editor.close(), reader.close()])
  }
})
