import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const WORKERD_HARNESS_TIMEOUT_MS = 30_000;

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(__dirname, 'migrations'));

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.test.toml' },
        miniflare: {
          ...(process.env.MATCH_BENCHMARK === '1' && { d1Databases: ['MATCH_BASELINE_DB'] }),
          bindings: {
            TEST_MIGRATIONS: migrations,
            MATCH_BENCHMARK: process.env.MATCH_BENCHMARK === '1',
          },
        },
      }),
    ],
    resolve: {
      alias: {
        '@game-judge/game-engine': path.resolve(__dirname, '../game-engine/src'),
      },
    },
    test: {
      include: ['src/**/__tests__/**/*.test.ts'],
      // Tests run inside workerd and drive real Durable Objects and D1 through many
      // round trips, so a stalled CI runner can exceed Vitest's 5-second default
      // without any defect. This is a harness budget, not an assertion: a deadlock
      // still fails, and no retries are configured.
      testTimeout: WORKERD_HARNESS_TIMEOUT_MS,
      hookTimeout: WORKERD_HARNESS_TIMEOUT_MS,
      setupFiles: ['./test/applyMigrations.ts'],
    },
  };
});
