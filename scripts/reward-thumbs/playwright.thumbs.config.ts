import path from 'node:path';

import { defineConfig } from '@playwright/test';

import base from '../../playwright.config';

/**
 * Reward thumbnail baker: shoots stills of seat flairs and seat entrances from
 * `/__bench/scene?thumb=<kind>:<id>` (the gacha preview tile) on a faked clock, so a frame at a
 * given time is the same on every run. The servers and base URL are the e2e config's own.
 *
 *   pnpm exec playwright test --config scripts/reward-thumbs/playwright.thumbs.config.ts
 *
 * `THUMB_MODE`, `THUMB_TARGETS`, `THUMB_FRACTIONS` and `THUMB_EFFECT_SCALES` are described in
 * `bake.spec.ts`;
 * `THUMB_WORKERS` sets the browser count.
 */
const ROOT = path.resolve(__dirname, '../..');
const servers = base.webServer === undefined ? [] : [base.webServer].flat();

export default defineConfig({
  ...base,
  // The e2e servers' commands are written from the repository root.
  webServer: servers.map((server) => ({ ...server, cwd: ROOT })),
  // The e2e config runs with reduced motion, under which the preview tile draws no scene
  // (`ResidentSceneLayer`, `ResidentAvatarTile`): the stills are of the full motion.
  use: { ...base.use, reducedMotion: 'no-preference' },
  testDir: '.',
  testMatch: /bake\.spec\.ts$/,
  retries: 0,
  workers: Number(process.env.THUMB_WORKERS ?? 1),
  fullyParallel: true,
  timeout: 10 * 60 * 1000,
  reporter: [['list']],
  outputDir: '../../test-results-thumbs',
  projects: [{ name: 'thumbs' }],
});
