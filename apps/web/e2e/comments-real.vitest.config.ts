import { defineConfig } from 'vitest/config'

// Preparatory tests use synthetic transport. They are NOT real HTTP integration.
export default defineConfig({ envDir: false, test: {
  include: ['e2e/comments-real.test.ts'], environment: 'jsdom',
} })
