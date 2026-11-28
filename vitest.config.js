// SHARED — written by the orchestrator. Spec: docs/features/algorithm-battle-arena/02-planning/test-strategy.md §1.1
// Vitest in Node only: no browser mode, no jsdom/happy-dom, no coverage provider (AC-64).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    environment: 'node',
    pool: 'forks',
    testTimeout: 20000,
    hookTimeout: 20000,
    restoreMocks: true,
    unstubGlobals: true,
    globals: false,
  },
});
