import { defineConfig, devices, type Project } from '@playwright/test';

import { PIXEL_BUDGET } from './e2e/visual-comparison/pixelBudget';
import base from './playwright.config';

/** Tag of the tests the WebKit iPhone project runs (and only those). */
const WEBKIT_IPHONE_TAG = /@webkit-iphone/;

/** Tag of the window-size matrix the viewports project runs (and only those). */
const VIEWPORTS_TAG = /@viewports/;

/**
 * Chromium flags for deterministic rasterization: with the default multi-threaded, partial
 * raster, anti-aliased edges (rounded corners, rotated dock cards) came out with a few pixels
 * different between two runs of the same commit in the pinned image. Single-threaded full
 * software raster made three update runs pixel-identical on all baselines (PR #526).
 */
const DETERMINISTIC_CHROMIUM: Project['use'] = {
  ...devices['Desktop Chrome'],
  deviceScaleFactor: 1,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
  colorScheme: 'light',
  reducedMotion: 'reduce',
  launchOptions: {
    args: [
      '--disable-gpu',
      '--disable-gpu-rasterization',
      '--num-raster-threads=1',
      '--disable-partial-raster',
      '--force-color-profile=srgb',
      '--disable-skia-runtime-opts',
      '--disable-lcd-text',
    ],
  },
};

/**
 * Visual gate (UI drift lock P2): screenshots of the shared-component gallery
 * (`/__bench/ui`) and the key pages, compared with the baselines committed in
 * `e2e/visual/__screenshots__/`.
 *
 * Baselines are only valid from one rendering environment, the official
 * Playwright image pinned to the installed `@playwright/test` version (fonts,
 * Chromium build, Skia). Run it only through `scripts/e2e-visual.mjs`
 * (`pnpm run e2e:visual`, `pnpm run e2e:visual:update`), which CI uses too.
 *
 * The servers, base URL and timeouts are the e2e config's own; this file
 * changes only what a screenshot comparison needs.
 */
export default defineConfig({
  ...base,
  webServer: Array.isArray(base.webServer)
    ? base.webServer.map((server) => ({ ...server, reuseExistingServer: false }))
    : base.webServer,
  testDir: './e2e/visual',
  // A retry would turn a flaky screenshot into a pass; the gate must be
  // deterministic on the first try.
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-visual' }]],
  outputDir: 'test-results-visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  // A compare run never writes a baseline, not even a missing one: it fails and leaves the
  // actual image in outputDir. Only `--update` (scripts/e2e-visual.mjs) rewrites baselines.
  updateSnapshots: 'none',
  expect: {
    ...base.expect,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      // The environment is pinned, so the gate takes the strictest comparison Playwright
      // exposes. Both knobs are needed: `maxDiffPixels` counts only the pixels whose colour
      // distance passes `threshold`, whose default (0.2 in YIQ space) let a whole grid of faint
      // rarity tints change unseen (8 avatars mythic → 71 753 changed pixels, none above 0.2,
      // after PR #570). The same comparator also decides when an update run's page is stable
      // (two equal consecutive shots), so 0 also stops a frame that still differs by a faint
      // colour from passing as stable.
      // Not covered: the comparator always skips pixels it classifies as anti-aliasing, with no
      // public option to count them, so a change confined to shape edges can still pass.
      ...PIXEL_BUDGET,
    },
  },
  use: {
    ...base.use,
    trace: 'off',
    screenshot: 'off',
  },
  projects: [
    {
      name: 'visual-390',
      // The WebKit iPhone and viewports projects own the tests tagged for them; everything else
      // is shot here.
      grepInvert: [WEBKIT_IPHONE_TAG, VIEWPORTS_TAG],
      use: { ...DETERMINISTIC_CHROMIUM, viewport: { width: 390, height: 844 } },
    },
    {
      // The window-size matrix (docs/DESIGN.md「Window classes」): each tagged describe sets its
      // own viewport.
      name: 'visual-viewports',
      grep: VIEWPORTS_TAG,
      use: DETERMINISTIC_CHROMIUM,
    },
    {
      // iOS draws the page with WebKit (WeChat, Safari, the Muse app's web view) at device pixel
      // ratio 3. The identity reveal's ink once rendered on Chromium and not at all there (a
      // runtime SVG filter on a large masked disc, PR #556), so the reveal's ink frames are also
      // shot with Playwright's WebKit under the iPhone 13 description (390×664 viewport, DPR 3,
      // touch). Only the tests tagged `@webkit-iphone` run here. Linux WebKit is not iOS WebKit
      // (scripts/reveal-art/README.md 「墨晕边缘」): this catches what Linux WebKit reproduces, and
      // a real iPhone remains the verdict. Full motion (the ink only exists in it); the page
      // renders at DPR 3 and, like every baseline here (`scale: 'css'`), is stored at 390×664 CSS
      // pixels: a stage that is not drawn still shows up; finer DPR 3 detail is not compared.
      name: 'visual-webkit-iphone',
      grep: WEBKIT_IPHONE_TAG,
      use: {
        ...devices['iPhone 13'],
        locale: 'zh-CN',
        timezoneId: 'Asia/Shanghai',
        colorScheme: 'light',
        reducedMotion: 'no-preference',
      },
    },
  ],
});
