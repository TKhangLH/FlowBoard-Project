import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  outputDir: './node_modules/.cache/pbi-012-playwright',
  reporter: 'list',
  use: { channel: 'chrome', baseURL: 'http://127.0.0.1:4178', viewport: { width: 1400, height: 900 }, trace: 'retain-on-failure' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4178 --strictPort',
    url: 'http://127.0.0.1:4178/',
    reuseExistingServer: false,
  },
})
