import { defineConfig } from 'vitest/config'

// Only the isolated launcher supplies this ephemeral loopback port.
const port = process.env.PBI046_FE_API_PORT
if (!port || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error('PBI-046 frontend disposable launcher required')
}
export default defineConfig({
  envDir: false,
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['integration/pbi046.local.test.tsx'],
    environment: './integration/environment.ts',
    environmentOptions: { jsdom: { url: `http://127.0.0.1:${port}/` } },
    testTimeout: 15000,
    hookTimeout: 20000,
  },
})
