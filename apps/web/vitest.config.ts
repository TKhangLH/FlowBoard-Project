import { defineConfig } from 'vitest/config'

export default defineConfig({
  envDir: false,
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    testTimeout: 20000,
  },
})
