import { defineConfig } from '@playwright/test'
import base from './playwright.config'

export default defineConfig({
  ...base,
  testMatch: 'inline-edit.spec.ts',
  outputDir: './node_modules/.cache/pbi-023-playwright',
  webServer: { ...base.webServer, reuseExistingServer: true },
})
