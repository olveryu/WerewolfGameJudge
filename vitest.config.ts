import path from 'node:path';

import { defineConfig } from 'vitest/config';

/**
 * Root project: cross-package contracts and every root script test under `scripts/`,
 * including the new-game generator suite. Each package runs its own unit tests.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@game-judge/game-engine': path.resolve(import.meta.dirname, 'packages/game-engine/src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    // Environment variables stubbed with vi.stubEnv are restored after every test.
    unstubEnvs: true,
    include: ['contracts/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
});
