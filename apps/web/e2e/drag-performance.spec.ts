import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { cardIds, listIds, setupMainApp } from './main-app'

type FrameProbe = Window & { finishDragSample?: () => unknown }
const nextFrame = (page: Page) => page.evaluate(() => new Promise<number>(requestAnimationFrame))

async function startSample(page: Page) {
  await page.evaluate(() => {
    const frames: number[] = []
    const tasks: number[] = []
    const startedAt = performance.now()
    let previous = 0
    let frameId: number
    const supported = PerformanceObserver.supportedEntryTypes.includes('longtask')
    const storeTasks = (entries: PerformanceEntry[]) => {
      for (const entry of entries) if (entry.startTime >= startedAt) tasks.push(entry.duration)
    }
    const observer = supported ? new PerformanceObserver(list => storeTasks(list.getEntries())) : null
    observer?.observe({ entryTypes: ['longtask'] })
    const tick = (time: number) => {
      if (previous) frames.push(time - previous)
      previous = time
      frameId = requestAnimationFrame(tick)
    }
    frameId = requestAnimationFrame(tick)
    const probe = window as FrameProbe
    probe.finishDragSample = () => {
      cancelAnimationFrame(frameId)
      if (observer) storeTasks(observer.takeRecords())
      observer?.disconnect()
      const sorted = frames.toSorted((a, b) => a - b)
      return {
        frames: frames.length,
        fps: Math.round(1000 * frames.length / frames.reduce((sum, interval) => sum + interval, 0) * 10) / 10,
        p95FrameMs: sorted[Math.ceil(sorted.length * 0.95) - 1],
        maxFrameMs: sorted.at(-1),
        framesOver25ms: frames.filter(interval => interval > 25).length,
        longTasks: supported ? tasks.filter(duration => duration >= 50) : null,
      }
    }
  })
}

test('measures Chrome frame timing when dragging across a 450-card board', async ({ page, browser }, info) => {
  test.skip(process.env.FLOWBOARD_DRAG_BENCHMARK !== '1', 'Run against a production build with FLOWBOARD_DRAG_BENCHMARK=1.')
  test.setTimeout(90_000)
  const fixture = await setupMainApp(page, 150)
  const lists = Object.values(listIds).map(id => page.locator(`[data-card-list="${id}"]`))
  await expect(page.locator('[data-card-list] [data-card-id]')).toHaveCount(450)
  const card = page.locator(`[data-card-list] [data-card-id="${cardIds.alpha}"]`)
  const targets = await Promise.all(lists.map(list => list.boundingBox()))
  const idle = await page.evaluate(async () => {
    const start = await new Promise<number>(requestAnimationFrame)
    let end = start
    for (let i = 0; i < 60; i++) end = await new Promise<number>(requestAnimationFrame)
    return Math.round(60_000 / (end - start) * 10) / 10
  })
  const profiler = process.env.FLOWBOARD_DRAG_TRACE === '1' ? await page.context().newCDPSession(page) : null
  const trace = profiler && new Promise<string>(resolve => {
    profiler.once('Tracing.tracingComplete', event => resolve(event.stream!))
  })
  if (profiler) await profiler.send('Tracing.start', {
    transferMode: 'ReturnAsStream',
    traceConfig: { includedCategories: [
      'toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing', 'v8',
      'disabled-by-default-v8.cpu_profiler',
    ] },
  })
  const mark = (name: string) => profiler ? page.evaluate(label => { performance.mark(label) }, name) : Promise.resolve()
  const trials = []
  for (let trial = 0; trial < lists.length; trial++) {
    const source = (await card.boundingBox())!
    const targetIndex = (trial + 1) % lists.length
    const target = targets[targetIndex]!
    const startX = source.x + source.width / 2
    const startY = source.y + source.height / 2
    const endX = target.x + target.width / 2
    await page.mouse.move(startX, startY)
    await startSample(page)
    await mark(`drag-${trial + 1}-start`)
    await page.mouse.down()
    await page.mouse.move(startX + 12, startY)
    await expect(card).toHaveAttribute('data-dragging', 'true')
    await mark(`drag-${trial + 1}-active`)
    const endY = target.y + 95
    // Drive the active mouse sensor from the page to avoid Playwright transport
    // delays between samples. Real mouse input still activates and drops the card.
    const inputEvents = await page.evaluate(({ startX, endX, endY }) => new Promise<number>(resolve => {
      const durationMs = 2_500
      const started = performance.now()
      let lastStep = -1
      let count = 0
      const move = (time: number) => {
        const elapsed = Math.max(0, time - started)
        const step = Math.floor(elapsed * 60 / 1000)
        if (step > lastStep) {
          lastStep = step
          const phase = Math.min(1, elapsed / durationMs)
          document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1,
            clientX: startX + (endX - startX) * phase,
            clientY: endY + 65 * Math.sin(phase * Math.PI * 6) }))
          count++
        }
        if (elapsed < durationMs) requestAnimationFrame(move)
        else resolve(count)
      }
      requestAnimationFrame(move)
    }), { startX, endX, endY })
    await expect(lists[targetIndex].locator('[data-drop-placeholder]')).toBeVisible()
    await page.mouse.move(endX, endY)
    await mark(`drag-${trial + 1}-drop`)
    await page.mouse.up()
    await nextFrame(page)
    await nextFrame(page)
    trials.push({ inputEvents, frameTiming: await page.evaluate(() => (window as FrameProbe).finishDragSample!()) })
    await expect(lists[targetIndex].locator(`[data-card-id="${cardIds.alpha}"]`)).toBeVisible()
    await expect(page.getByText('Đang lưu vị trí…')).toHaveCount(0)
    await mark(`drag-${trial + 1}-settled`)
  }
  if (profiler && trace) {
    await profiler.send('Tracing.end')
    const handle = await trace
    const chunks: Buffer[] = []
    let eof = false
    while (!eof) {
      const chunk = await profiler.send('IO.read', { handle })
      chunks.push(Buffer.from(chunk.data, chunk.base64Encoded ? 'base64' : 'utf8'))
      eof = chunk.eof
    }
    await profiler.send('IO.close', { handle })
    const path = info.outputPath('chrome-performance.json')
    await writeFile(path, Buffer.concat(chunks))
    await info.attach('Chrome Performance', { path, contentType: 'application/json' })
  }
  expect(fixture.writes).toEqual(Array(3).fill(`PATCH /api/cards/${cardIds.alpha}/move`))
  expect(fixture.unexpected).toEqual([])
  const result = JSON.stringify({ browser: browser.version(), cards: 450, idleFps: idle, trials }, null, 2)
  console.log(result)
  await info.attach('drag-frame-timing.json', { contentType: 'application/json', body: result })
})
