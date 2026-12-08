import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false, // integration tests share one database
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
