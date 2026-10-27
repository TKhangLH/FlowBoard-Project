import { defineConfig } from 'vitest/config';

export default defineConfig({
  envDir: false,
  test: { include: ['tests/authorization/**/*.test.{ts,mts}'], fileParallelism: false },
});
