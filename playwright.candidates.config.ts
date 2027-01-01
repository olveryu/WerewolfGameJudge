import { defineConfig } from '@playwright/test';

import visual from './playwright.visual.config';

const images = process.env.VISUAL_CANDIDATES;
if (!images || !/^test-results\/visual-local\/[\w-]+\/images$/.test(images))
  throw new Error('Expected isolated candidate directory');

/** Never seed or write tracked snapshots while collecting a local review. */
export default defineConfig({
  ...visual,
  snapshotPathTemplate: `{testDir}/../../${images}/{arg}{ext}`,
  reporter: [['list'], ['./scripts/visual-ci.mjs']],
  updateSnapshots: 'all',
});
