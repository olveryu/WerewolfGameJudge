import { defineConfig } from '@playwright/test';

import base from '../../playwright.config';

/**
 * Reward thumbnail baker: shoots stills of seat flairs, seat entrances, frames and pets from
 * `/__bench/scene?thumb=<kind>:<id>` (the gacha preview tile) on a faked clock, so a frame at a
 * given time is the same on every run. The servers and base URL are the e2e config's own.
 *
 *   pnpm exec playwright test --config scripts/reward-thumbs/playwright.thumbs.config.ts
 *
 * `THUMB_TARGETS` (comma list of `<kind>:<id>`) and `THUMB_FRACTIONS` (comma list of fractions
 * of each item's timeline) pick what to shoot; output goes to `reward-thumbs-out/`.
 */
export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: /bake\.spec\.ts$/,
  retries: 0,
  workers: 1,
  timeout: 10 * 60 * 1000,
  reporter: [['list']],
  outputDir: '../../test-results-thumbs',
  projects: [{ name: 'thumbs' }],
});
