import { expect, test } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const payload = '<img src=x onerror="window.__pbi037++">'
const filename = `${payload} & tiếng Việt.png`
const markdown = [
  '<script>window.__pbi037++</script>', '', '<img src=x onerror="window.__pbi037++">', '',
  '<svg onload="window.__pbi037++"></svg>', '', '<iframe srcdoc="<script>parent.__pbi037++</script>"></iframe>', '',
  '[mixed](JaVaScRiPt:window.__pbi037++)', '[entity](javascript&#58;window.__pbi037++)',
  '[data](data:text/html,bad)', '[encoded](javascript%3Awindow.__pbi037++)', '',
  '**Tiếng Việt & script onerror**', '', '[Tài liệu](https://example.test/safe "Ghi chú <img>")', '',
  '```html', '<img src=x onerror="window.__pbi037++">', '```',
].join('\n')

async function fixture(page: Page, info: TestInfo) {
  const state = {
    description: '', cover: false, writes: [] as string[], denied: 0, hold: '' as '' | 'description' | 'comment' | 'assignee',
    release: () => {}, pending: false,
    assigneeFailure: false,
    comments: [{ id: id(7), cardId: id(2), content: `@${payload} — tiếng Việt & script onerror`,
      contentHtml: '<iframe srcdoc="<script>parent.__pbi037++</script>"></iframe>', isEdited: false,
      mentions: [
        { userId: id(4), displayName: payload, start: 0, end: payload.length + 1, isActive: true },
        { userId: null, displayName: payload, start: 1, end: 4, isActive: false },
        { userId: null, displayName: payload, start: 500, end: 999, isActive: false },
      ],
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      author: { id: id(4), fullName: payload, email: 'synthetic@example.test', avatarUrl: null, initials: 'S' },
    }],
  }
  const errors = { page: [] as string[], console: [] as string[], outside: [] as string[], unhandled: [] as string[] }
  page.on('pageerror', error => errors.page.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.console.push(message.text()) })
  await page.addInitScript(() => { window.__pbi037 = 0 })
  const file = () => ({ id: id(3), cardId: id(2), filename, sizeBytes: 68, mimeType: 'image/png',
    uploadedBy: { id: id(4), name: payload }, createdAt: '2026-01-01T00:00:00.000Z', isImage: true, isCover: state.cover })
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== 'http://127.0.0.1:4187') { errors.outside.push(url.origin); await route.abort(); return }
    if (url.pathname === '/fixtures/synthetic.png') {
      await route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4uoAAAAASUVORK5CYII=', 'base64') })
      return
    }
    if (url.pathname === '/fixtures/download') {
      await route.fulfill({ contentType: 'application/octet-stream', headers: { 'content-disposition': 'attachment; filename="synthetic.png"' }, body: 'synthetic fixture' })
      return
    }
    if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
    const method = request.method()
    if (method !== 'GET') state.writes.push(`${method} ${url.pathname}`)
    const send = (data: unknown) => route.fulfill({ json: { data } })
    if (state.denied && method !== 'GET') {
      await route.fulfill({ status: state.denied, json: { code: state.denied === 403 ? 'FORBIDDEN' : 'UNAUTHENTICATED', message: 'Synthetic denied' } })
      return
    }
    if (url.pathname === '/api/auth/refresh') { await route.fulfill({ status: 401, json: { message: 'Synthetic expired' } }); return }
    if (url.pathname.endsWith('/mention-suggestions')) { await send([{ id: id(4), fullName: payload }, { id: id(9), fullName: 'Tên Việt script onerror' }]); return }
    if (url.pathname.endsWith('/assignable-members')) {
      await send([{ id: id(10), fullName: 'Synthetic candidate', email: 'candidate@example.test', role: 'Member', avatarUrl: null, initials: 'C' }]); return
    }
    if (url.pathname.endsWith('/assignees') && method === 'POST') {
      if (state.hold === 'assignee') { state.pending = true; await new Promise<void>(resolve => { state.release = resolve }) }
      if (state.assigneeFailure) {
        await route.fulfill({ status: 403, json: { code: 'FORBIDDEN', message: 'Old synthetic assignment denied' } }); return
      }
      await send({ cardId: id(2), assignees: [{ id: id(10), fullName: 'Synthetic candidate', email: 'candidate@example.test', avatarUrl: null, initials: 'C' }] }); return
    }
    if (url.pathname.endsWith('/checklists')) { await send({ checklists: [] }); return }
    if (url.pathname.endsWith('/archived')) { await send({ cards: [], lists: [] }); return }
    if (url.pathname.endsWith('/members')) { await send([{ id: id(4), fullName: payload, email: 'synthetic@example.test', role: 'Member', avatarUrl: null, initials: 'S' }]); return }
    if (url.pathname.endsWith('/url')) {
      await send({ url: `${url.origin}/fixtures/${url.searchParams.get('download') === 'true' ? 'download' : 'synthetic.png'}`, expiresIn: 300 }); return
    }
    if (url.pathname.endsWith('/attachments')) { await send({ attachments: [file()], coverAttachment: state.cover ? file() : null }); return }
    if (url.pathname.endsWith('/cover')) { state.cover = method !== 'DELETE'; await send(state.cover ? { coverAttachment: file() } : null); return }
    if (url.pathname.endsWith('/comments') && method === 'GET') { await send(state.comments); return }
    if (url.pathname.endsWith('/comments') && method === 'POST') {
      const body = request.postDataJSON()
      const item = { ...state.comments[0], id: id(8), content: body.content, mentions: (body.mentions ?? []).map((m: { start: number; end: number }) => ({ ...m,
        displayName: body.content.slice(m.start + 1, m.end), isActive: true })) }
      state.comments.push(item)
      if (state.hold === 'comment') { state.pending = true; await new Promise<void>(resolve => { state.release = resolve }) }
      await send(item); return
    }
    if (url.pathname.startsWith('/api/comments/')) {
      const index = state.comments.findIndex(comment => comment.id === url.pathname.split('/').at(-1))
      if (method === 'DELETE') { state.comments.splice(index, 1); await send({ success: true }); return }
      const body = request.postDataJSON()
      state.comments[index] = { ...state.comments[index], content: body.content, mentions: (body.mentions ?? []).map((m: { start: number; end: number }) => ({ ...m,
        displayName: body.content.slice(m.start + 1, m.end), isActive: true })), isEdited: true }
      await send(state.comments[index]); return
    }
    if (url.pathname === `/api/cards/${id(2)}`) {
      if (method === 'PATCH') {
        state.description = request.postDataJSON().description
        if (state.hold === 'description') { state.pending = true; await new Promise<void>(resolve => { state.release = resolve }) }
      }
      await send({ id: id(2), listId: id(6), title: 'Synthetic card', description: state.description }); return
    }
    if (url.pathname === `/api/boards/${id(1)}/cards`) {
      await send({ cards: [{ id: id(2), listId: id(6), listTitle: 'Synthetic list', title: 'Synthetic card',
        description: state.description, position: 'a0', dueDate: null, assignees: [], labels: [], coverAttachment: state.cover ? file() : null }],
        lists: [{ id: id(6), title: 'Synthetic list', position: 0 }], nextOffset: null }); return
    }
    errors.unhandled.push(`${method} ${url.pathname}`)
    await route.fulfill({ status: 500, json: { message: 'Unhandled synthetic route' } })
  })
  return { state, async check() {
    expect(await page.evaluate(() => window.__pbi037)).toBe(0)
    expect(await page.locator('.flow-modal').locator('script, iframe, svg[onload], img[onerror], [onclick]').count()).toBe(0)
    expect(errors.page).toEqual([]); expect(errors.outside).toEqual([]); expect(errors.unhandled).toEqual([])
    // Expected HTTP-denial resource messages are recorded, never hidden as a pass.
    expect(errors.console.filter(message => !/Failed to load resource: the server responded with a status of (401|403)/.test(message))).toEqual([])
    const path = info.outputPath('diagnostics.json')
    await mkdir(info.outputDir, { recursive: true })
    await writeFile(path, JSON.stringify({ ...errors, executionMarker: 0, writes: state.writes, expectedDenial: state.denied }, null, 2))
    await info.attach('synthetic-diagnostics', { path, contentType: 'application/json' })
  } }
}
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Chi tiết thẻ: Synthetic card', exact: true })
async function open(page: Page, query = '') {
  await page.goto(`/e2e/pbi037-harness.html${query}`)
  await expect(dialog(page)).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Viết bình luận' })).toBeEnabled()
}

test('Markdown preview/save/reload/reopen preserves safe text and never executes payloads', async ({ page }, info) => {
  const f = await fixture(page, info)
  await open(page)
  await page.getByRole('button', { name: 'Thêm mô tả chi tiết hơn...' }).click()
  await page.getByRole('textbox', { name: 'Mô tả Markdown' }).fill(markdown)
  await page.getByRole('tab', { name: 'Xem trước' }).click()
  const region = page.getByRole('region', { name: 'Mô tả', exact: true })
  await expect(region.locator('strong')).toHaveText('Tiếng Việt & script onerror')
  await expect(region.locator('pre code')).toHaveText(`${payload}\n`)
  await expect(region.getByRole('link', { name: 'Tài liệu' })).toHaveAttribute('rel', 'noopener noreferrer')
  expect(await region.locator('a').evaluateAll(links => links.every(link => !/^(javascript|data|vbscript):/i.test(link.href)))).toBe(true)
  await region.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(region.getByRole('textbox')).toHaveCount(0)
  expect(f.state.description).toBe(markdown)
  await dialog(page).getByRole('button', { name: 'Đóng cửa sổ' }).click()
  await page.getByRole('button', { name: 'Mở lại thẻ fixture' }).click()
  await expect(region.locator('strong')).toHaveText('Tiếng Việt & script onerror')
  await f.check()
  await page.reload()
  await expect(region.locator('strong')).toHaveText('Tiếng Việt & script onerror')
  await page.screenshot({ path: info.outputPath('safe-content.png') })
  await f.check()
})

test('filename/author/contentHtml/mention suggestions remain text, safe cover and Observer download work', async ({ page }, info) => {
  const f = await fixture(page, info)
  await open(page, `?commentId=${encodeURIComponent('"], [data-other="x')}`)
  const comments = page.getByRole('region', { name: 'Bình luận của thẻ' })
  await expect(comments.locator('p.whitespace-pre-wrap')).toHaveText(`@${payload} — tiếng Việt & script onerror`)
  const composer = page.getByRole('combobox', { name: 'Viết bình luận' })
  await composer.fill('@')
  await expect(page.getByRole('option').first()).toContainText(payload)
  await page.getByRole('option').first().click()
  await expect(composer).toHaveValue(`@${payload} `)
  await composer.fill('@')
  await page.getByRole('option').nth(1).click()
  await expect(composer).toHaveValue('@Tên Việt script onerror ')
  await comments.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(comments.locator('[data-comment-id]').last()).toContainText('@Tên Việt script onerror')
  const own = comments.locator(`[data-comment-id="${id(8)}"]`)
  await own.getByRole('button', { name: 'Chỉnh sửa' }).click()
  await own.getByRole('combobox').press('Home')
  await own.getByRole('combobox').pressSequentially('Xin chào ')
  await own.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(own.locator('p.whitespace-pre-wrap')).toHaveText('Xin chào @Tên Việt script onerror')
  expect(f.state.comments.at(-1)?.mentions).toMatchObject([{ start: 9, end: 9 + '@Tên Việt script onerror'.length }])
  await own.getByRole('button', { name: 'Xóa', exact: true }).click()
  await own.getByRole('button', { name: 'Xác nhận xóa' }).click()
  await expect(own).toHaveCount(0)
  const menu = page.getByRole('button', { name: `Tùy chọn cho ${filename}`, exact: true })
  await menu.click()
  await page.getByRole('menuitem', { name: `Xóa ${filename}` }).click()
  await expect(page.getByRole('group', { name: `Xác nhận xóa ${filename}` })).toBeVisible()
  await page.getByRole('group', { name: `Xác nhận xóa ${filename}` }).getByRole('button', { name: 'Hủy' }).click()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Đặt làm ảnh bìa' }).click()
  await expect(page.getByAltText('Ảnh bìa: Synthetic card')).toBeVisible()
  await page.getByRole('button', { name: 'Thay đổi ảnh bìa' }).click()
  await expect(page.getByRole('button', { name: `Đặt ${filename} làm ảnh bìa` })).toBeVisible()
  await page.evaluate(() => window.pbi037.role('Observer'))
  await expect(page.getByRole('dialog', { name: 'Ảnh bìa', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Ảnh bìa', exact: true }).click()
  await expect(page.getByRole('button', { name: `Đặt ${filename} làm ảnh bìa` })).toBeDisabled()
  await page.getByRole('button', { name: 'Đóng popover' }).click()
  // The selected cover is intentionally excluded from the ordinary attachment list.
  await page.evaluate(() => window.pbi037.role('Member'))
  await page.getByRole('button', { name: 'Ảnh bìa', exact: true }).click()
  await page.getByRole('button', { name: 'Gỡ ảnh bìa' }).click()
  await page.getByRole('button', { name: 'Đóng popover' }).click()
  await page.evaluate(() => window.pbi037.role('Observer'))
  const before = f.state.writes.length
  await menu.click()
  await expect(page.getByRole('menuitem', { name: `Xóa ${filename}` })).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Tải xuống' }).click()
  expect((await download).suggestedFilename()).toBeTruthy()
  expect(f.state.writes).toHaveLength(before)
  await f.check()
  await page.reload()
  await expect(comments.locator('p.whitespace-pre-wrap')).toHaveText(`@${payload} — tiếng Việt & script onerror`)
  await f.check()
})

test('downgrade closes description, composer, attachment confirmation and move popover without new writes', async ({ page }, info) => {
  const f = await fixture(page, info)
  await open(page, `?commentId=${encodeURIComponent('"]')}`)
  for (const role of ['Admin', 'Member']) {
    await page.evaluate(role => window.pbi037.role(role), role)
    await page.getByRole('button', { name: 'Thêm mô tả chi tiết hơn...' }).click()
    await page.getByRole('textbox', { name: 'Mô tả Markdown' }).fill('Bản nháp')
    await page.getByRole('combobox', { name: 'Viết bình luận' }).fill('Bản nháp bình luận')
    await page.getByRole('button', { name: `Tùy chọn cho ${filename}` }).click()
    await page.getByRole('menuitem', { name: `Xóa ${filename}` }).click()
    await page.getByRole('button', { name: 'Thêm thao tác cho thẻ' }).click()
    await page.getByRole('button', { name: 'Di chuyển thẻ', exact: true }).click()
    await page.evaluate(() => window.pbi037.role('Observer'))
    await expect(page.getByRole('textbox', { name: 'Mô tả Markdown' })).toHaveCount(0)
    await expect(page.getByRole('combobox')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Xác nhận xóa' })).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Di chuyển thẻ', exact: true })).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Thao tác thẻ', exact: true })).toHaveCount(0)
    const actions = page.getByRole('button', { name: 'Thêm thao tác cho thẻ' })
    await actions.click()
    await expect(page.getByRole('button', { name: 'Di chuyển thẻ', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Lưu trữ thẻ', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Sao chép', exact: true })).toBeVisible()
    await actions.click()
    await expect(page.getByRole('button', { name: 'Đính kèm' })).toBeVisible()
    await page.evaluate(() => window.pbi037.role('Member'))
    await expect(page.getByRole('textbox', { name: 'Mô tả Markdown' })).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Viết bình luận' })).toHaveValue('')
    expect(f.state.writes).toEqual([])
  }
  await f.check()
})

for (const change of ['role', 'board', 'account', 'membership'] as const) {
  test(`late description response after ${change} does not update the open UI`, async ({ page }, info) => {
    const f = await fixture(page, info)
    f.state.hold = 'description'
    await open(page)
    await page.getByRole('button', { name: 'Thêm mô tả chi tiết hơn...' }).click()
    await page.getByRole('textbox', { name: 'Mô tả Markdown' }).fill('**Late response**')
    await page.getByRole('region', { name: 'Mô tả', exact: true }).getByRole('button', { name: 'Lưu', exact: true }).click()
    await expect.poll(() => f.state.pending).toBe(true)
    await page.evaluate(change => {
      if (change === 'role') window.pbi037.role('Observer')
      if (change === 'board') window.pbi037.navigate('other')
      if (change === 'account') window.pbi037.account()
      if (change === 'membership') window.pbi037.removeMembership()
    }, change)
    const response = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().endsWith(`/api/cards/${id(2)}`))
    f.state.release()
    await (await response).finished()
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
    await expect(page.locator('.card-description strong')).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: 'Mô tả Markdown' })).toHaveCount(0)
    if (change === 'account') {
      await expect(page.getByRole('combobox', { name: 'Viết bình luận' })).toHaveCount(0)
      await expect(page.getByLabel('Chọn hoặc kéo thả một file (tối đa 10MB)')).toHaveCount(0)
    }
    expect(f.state.writes).toHaveLength(1)
    await f.check()
  })
}

test('late comment response after downgrade is ignored and no draft returns', async ({ page }, info) => {
  const f = await fixture(page, info)
  f.state.hold = 'comment'
  await open(page)
  await page.getByRole('combobox', { name: 'Viết bình luận' }).fill('Late comment')
  await page.getByRole('region', { name: 'Bình luận của thẻ' }).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect.poll(() => f.state.pending).toBe(true)
  await page.evaluate(() => window.pbi037.role('Observer'))
  const response = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/comments'))
  f.state.release()
  await (await response).finished()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  await expect(page.getByText('Late comment', { exact: true })).toHaveCount(0)
  await page.evaluate(() => window.pbi037.role('Member'))
  await expect(page.getByRole('combobox', { name: 'Viết bình luận' })).toHaveValue('')
  expect(f.state.writes).toHaveLength(1)
  await f.check()
})

for (const role of [undefined, 'OWNER']) {
  test(`role ${String(role)} denies writing without removing read navigation`, async ({ page }, info) => {
    const f = await fixture(page, info)
    await open(page)
    await page.evaluate(role => window.pbi037.role(role), role)
    await expect(page.getByRole('combobox')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Thêm mô tả chi tiết hơn...' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Thêm thao tác cho thẻ' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Di chuyển thẻ' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Mở danh sách thành viên' })).toBeVisible()
    expect(f.state.writes).toEqual([])
    await f.check()
  })
}

test('simulated HTTP 403 closes writing and reports denial without saved success', async ({ page }, info) => {
  const f = await fixture(page, info)
  await open(page)
  f.state.denied = 403
  await page.getByRole('combobox', { name: 'Viết bình luận' }).fill('Synthetic denied')
  await page.getByRole('region', { name: 'Bình luận của thẻ' }).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Synthetic denied' })).toBeVisible()
  await expect(page.getByRole('combobox')).toHaveCount(0)
  expect(f.state.writes).toHaveLength(1)
  await f.check()
})

for (const change of ['role', 'account'] as const) {
  for (const completion of ['success', 'failure'] as const) {
    test(`late assignee ${completion} after ${change} preserves fresh cache without stale feedback`, async ({ page }, info) => {
      const f = await fixture(page, info)
      f.state.hold = 'assignee'
      f.state.assigneeFailure = completion === 'failure'
      await open(page)
      const members = page.getByRole('region', { name: 'Thành viên', exact: true })
      await members.getByRole('button', { name: 'Thành viên', exact: true }).click()
      await page.getByRole('checkbox', { name: 'Synthetic candidate', exact: true }).check()
      await expect.poll(() => f.state.pending).toBe(true)
      expect(await page.evaluate(() => window.pbi037.assigneeIds())).toEqual([id(10)])
      await page.evaluate(change => {
        if (change === 'role') window.pbi037.role('Observer')
        else window.pbi037.account()
        window.pbi037.freshAssignees()
      }, change)
      await expect(page.getByRole('checkbox', { name: 'Synthetic candidate' })).toHaveCount(0)
      const response = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/assignees'))
      f.state.release()
      await (await response).finished()
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
      expect(await page.evaluate(() => window.pbi037.assigneeIds())).toEqual([id(11)])
      await expect(members.getByRole('img', { name: 'Synthetic fresh member', exact: true })).toBeVisible()
      await expect(page.getByText('Old synthetic assignment denied', { exact: true })).toHaveCount(0)
      expect(f.state.writes).toEqual([`POST /api/cards/${id(2)}/assignees`])
      await f.check()
    })
  }
}
