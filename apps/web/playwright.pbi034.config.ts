import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Isolated fixture suite: never contacts an application API or database.
export default defineConfig({
  ...base,
  testMatch: ['pbi034.spec.ts', 'pbi034-views.spec.ts', 'pbi034-calendar.spec.ts', 'pbi034-responsive-keyboard.spec.ts', 'pbi034-review.spec.ts'],
  outputDir: './node_modules/.cache/pbi034/browser-results',
  reporter: [['list'], ['json', { outputFile: './node_modules/.cache/pbi034/browser.json' }]],
  use: { baseURL: 'http://127.0.0.1:4178', timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: (['chrome', 'msedge', 'firefox', 'webkit'] as const).flatMap(browser =>
    [360, 1440].flatMap(width => (['light', 'dark'] as const).map(colorScheme => ({
      name: `${browser}-${width}-${colorScheme}`,
      use: { browserName: browser === 'chrome' || browser === 'msedge' ? 'chromium' as const : browser,
        ...(browser === 'chrome' || browser === 'msedge' ? { channel: browser } : {}),
        viewport: { width, height: 900 }, colorScheme },
    })))),
})
