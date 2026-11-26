import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Use an explicitly started, isolated mock dev server. On Windows this also
// avoids the shared runner's subprocess shutdown waiting after tests finish.
export default defineConfig({
  ...base,
  testMatch: 'global-search.spec.ts',
  outputDir: './node_modules/.cache/pbi-047-playwright',
  use: { ...base.use, baseURL: 'http://127.0.0.1:4179' },
  webServer: undefined,
})
