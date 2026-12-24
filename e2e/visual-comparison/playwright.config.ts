import { defineConfig } from '@playwright/test';

import { PIXEL_BUDGET } from './pixelBudget';

/** File-only gate: the pinned browser shards already rendered and settled every screenshot. */
export default defineConfig({
  testDir: '.',
  workers: 1,
  retries: 0,
  reporter: 'dot',
  outputDir: '../../test-results-visual',
  snapshotPathTemplate: '{testDir}/../visual/__screenshots__/{arg}{ext}',
  updateSnapshots: 'none',
  expect: { toMatchSnapshot: PIXEL_BUDGET },
});
