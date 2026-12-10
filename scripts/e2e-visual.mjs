#!/usr/bin/env node
/**
 * Visual gate runner (UI drift lock P2): the one way to run `e2e/visual`.
 *
 * Screenshot baselines are only comparable from one rendering environment, so the suite runs
 * inside the official Playwright image whose tag is the installed `@playwright/test` version
 * (fonts, Chromium build and rasterizer are then identical on every machine); see
 * `scripts/lib/playwrightImage.mjs`. CI calls this script too
 * (`.github/workflows/e2e-run.yml`, suite `visual`).
 *
 * Usage:
 *   node scripts/e2e-visual.mjs            compare with the committed baselines
 *   node scripts/e2e-visual.mjs --update   rewrite the baselines
 * Any further arguments are passed to `playwright test`.
 */
import { runPlaywrightInImage } from './lib/playwrightImage.mjs';

const args = process.argv.slice(2);
const update = args.includes('--update');
const passThrough = args.filter((arg) => arg !== '--update');

process.exit(
  runPlaywrightInImage({
    label: `e2e-visual · ${update ? 'update baselines' : 'compare'}`,
    playwrightArgs: [
      'test',
      '--config',
      'playwright.visual.config.ts',
      ...(update ? ['--update-snapshots=all'] : []),
      ...passThrough,
    ],
    envNames: ['CI', 'GITHUB_ACTIONS', 'E2E_ASSET_ORIGIN_PORT'],
  }),
);
