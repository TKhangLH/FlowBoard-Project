import { defineConfig } from '@playwright/test'

// Preparation only. Reuse an operator/runner-started FE; never start a backend.
export default defineConfig({
  testDir: '.', testMatch: 'comments-harness.spec.ts', workers: 1, timeout: 60000,
  outputDir: '../node_modules/.cache/fe018-harness-results', reporter: 'list',
  use: { channel: 'chrome', baseURL: 'http://127.0.0.1:4178',
    viewport: { width: 1400, height: 900 }, trace: 'off', video: 'off', screenshot: 'off' },
})
