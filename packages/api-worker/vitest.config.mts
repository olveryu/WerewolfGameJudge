import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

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
      setupFiles: ['./test/applyMigrations.ts'],
    },
  };
});
