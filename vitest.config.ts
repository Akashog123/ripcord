import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.ts'],
    // Tests start real Git, Node and shells, which is slow on a busy or small computer. More workers make it slower.
    testTimeout: 90_000,
    maxWorkers: Math.max(1, Math.min(4, availableParallelism() - 1)),
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'lcov'],
    },
  },
});
