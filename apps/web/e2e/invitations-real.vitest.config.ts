import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  envDir: false,
  esbuild: { jsx: 'automatic' },
  root: fileURLToPath(new URL('..', import.meta.url)),
  test: {
    include: ['e2e/invitations-real.test.tsx'], environment: 'jsdom',
    hookTimeout: 30000, testTimeout: 20000, fileParallelism: false,
    env: { NODE_ENV: 'test' },
  },
})
