import { defineConfig } from 'vitest/config';
// Vite must not auto-load .env files, including variables with the VITE_ prefix.
export default defineConfig({ envDir: false, test: { include: ['tests/**/*.test.{ts,mts}'], testTimeout: 20000, hookTimeout: 30000,
  fileParallelism: false, env: { NODE_ENV: 'test' } } });
