import { defineConfig } from '@playwright/test'
import base from './playwright.config'

export default defineConfig({ ...base,
  testMatch: 'pbi037.spec.ts',
  testIgnore: [],
  outputDir: './node_modules/.cache/pbi-037-playwright',
  use: { ...base.use, baseURL: 'http://127.0.0.1:4187' },
  projects: [
    { name: 'chrome-desktop', use: { viewport: { width: 1400, height: 900 } } },
    { name: 'chrome-mobile', use: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } },
  ],
  // Start the isolated Vite config explicitly, as in playwright.search.config.
  // Avoid the existing Windows webServer shutdown hang; runner checks stay intact.
  webServer: undefined,
})
