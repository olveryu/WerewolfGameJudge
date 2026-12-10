#!/usr/bin/env node
/**
 * Runs Playwright inside the pinned Playwright image (`scripts/lib/playwrightImage.mjs`).
 * CI runs every Playwright suite this way, so no workflow installs browser system packages
 * with apt; the screenshot gate has its own entry, `scripts/e2e-visual.mjs`.
 *
 * Usage:
 *   node scripts/playwright-image.mjs [--pass-env NAME,NAME…] -- <playwright arguments>
 *
 * `CI` and `GITHUB_ACTIONS` are forwarded when set. Each `--pass-env` name is forwarded as well
 * and must be set: a listed name that is missing is a broken caller, not an optional input.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { runPlaywrightInImage } from './lib/playwrightImage.mjs';

const ALWAYS_FORWARDED = ['CI', 'GITHUB_ACTIONS'];

/**
 * @param {string[]} argv arguments after the script path
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {{ envNames: string[], playwrightArgs: string[] }}
 */
export function parsePlaywrightImageArgs(argv, env) {
  const separator = argv.indexOf('--');
  if (separator === -1) {
    throw new Error('[playwright-image] expected `--` before the Playwright arguments');
  }
  const { values } = parseArgs({
    args: argv.slice(0, separator),
    options: { 'pass-env': { type: 'string', multiple: true } },
    strict: true,
    allowPositionals: false,
  });
  const playwrightArgs = argv.slice(separator + 1);
  if (playwrightArgs.length === 0) {
    throw new Error('[playwright-image] no Playwright arguments after `--`');
  }
  const passEnv = (values['pass-env'] ?? []).flatMap((list) => list.split(','));
  const invalid = passEnv.filter((name) => !/^[A-Z][A-Z0-9_]*$/.test(name));
  if (invalid.length > 0) {
    throw new Error(`[playwright-image] invalid --pass-env name(s): ${JSON.stringify(invalid)}`);
  }
  const missing = passEnv.filter((name) => env[name] === undefined);
  if (missing.length > 0) {
    throw new Error(`[playwright-image] --pass-env names not set: ${missing.join(', ')}`);
  }
  return { envNames: [...new Set([...ALWAYS_FORWARDED, ...passEnv])], playwrightArgs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { envNames, playwrightArgs } = parsePlaywrightImageArgs(process.argv.slice(2), process.env);
  process.exit(runPlaywrightInImage({ label: 'playwright-image', playwrightArgs, envNames }));
}
