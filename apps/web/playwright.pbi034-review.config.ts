import { defineConfig } from '@playwright/test'
import base from './playwright.pbi034.config'

export default defineConfig({
  ...base,
  testMatch: 'pbi034-review.spec.ts',
  outputDir: './node_modules/.cache/pbi034/review-results',
  reporter: [['list'], ['json', { outputFile: './node_modules/.cache/pbi034/review-browser.json' }]],
  use: { ...base.use, trace: 'on' },
})
