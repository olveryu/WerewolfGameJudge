/**
 * The one way to run Playwright inside the official Playwright image.
 *
 * The image tag is the installed `@playwright/test` version, so the browsers, the system
 * libraries and the fonts are the ones that Playwright release was built and tested against.
 * Nothing is installed with apt on the host: a CI runner's apt sources are not part of the
 * run (a runner that comes up with no Ubuntu archive source fails `playwright install-deps`
 * before any test runs).
 *
 * The repository (with its installed node_modules and, on CI, the prebuilt
 * `packages/web/dist`) is mounted at its own path; the container shares the host network so
 * the API (:8787) and web (:8081) servers that the Playwright configs start are reachable as
 * on the host.
 *
 * Callers: `scripts/e2e-visual.mjs` (the screenshot gate) and `scripts/playwright-image.mjs`
 * (any other Playwright run on CI).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);

/** Writable home inside the container (the image's home belongs to its own user). */
const HOME = '/tmp/playwright-image-home';
const BIN = `${HOME}/bin`;

/** @param {string} version installed `@playwright/test` version */
export function playwrightImageFor(version) {
  return `mcr.microsoft.com/playwright:v${version}-noble`;
}

/** @param {string} packageManager the root `package.json` `packageManager` field */
export function pinnedPnpm(packageManager) {
  if (!/^pnpm@\d+\.\d+\.\d+$/.test(packageManager)) {
    throw new Error(`[playwright-image] packageManager must pin pnpm@x.y.z, got ${packageManager}`);
  }
  return packageManager;
}

/**
 * `docker run` arguments for one `pnpm exec playwright …` run.
 *
 * @param {{
 *   root: string,
 *   uid: number,
 *   gid: number,
 *   image: string,
 *   packageManager: string,
 *   env: ReadonlyArray<readonly [string, string]>,
 *   playwrightArgs: readonly string[],
 * }} options
 */
export function dockerRunArgs({ root, uid, gid, image, packageManager, env, playwrightArgs }) {
  return [
    'run',
    '--rm',
    '--network=host',
    '--ipc=host',
    '--init',
    // Files written into the mounted repository keep the caller's ownership.
    '--user',
    `${uid}:${gid}`,
    '-e',
    `HOME=${HOME}`,
    ...env.flatMap(([name, value]) => ['-e', `${name}=${value}`]),
    '-v',
    `${root}:${root}`,
    '-w',
    root,
    image,
    'bash',
    '-c',
    // The image has no corepack (CI run 46059503167: `corepack: command not found`), so npm
    // installs the pnpm pinned by `packageManager` into the container's home and puts it on
    // PATH: the Playwright configs' servers call `pnpm` themselves.
    `npm install --global --silent --prefix ${HOME} ${packageManager} && PATH=${BIN}:$PATH pnpm exec playwright "$@"`,
    'playwright-image',
    ...playwrightArgs,
  ];
}

/**
 * Runs `pnpm exec playwright <playwrightArgs>` in the pinned image and returns its exit status.
 * The named environment variables that are set on the host are forwarded; unset ones are not.
 *
 * @param {{ label: string, playwrightArgs: readonly string[], envNames: readonly string[] }} options
 * @returns {number}
 */
export function runPlaywrightInImage({ label, playwrightArgs, envNames }) {
  const { version } = require('@playwright/test/package.json');
  const { packageManager } = require('../../package.json');
  const image = playwrightImageFor(version);

  try {
    execFileSync('docker', ['version', '--format', '{{.Server.Version}}'], { stdio: 'ignore' });
  } catch (cause) {
    console.error(
      `[${label}] Docker is required: Playwright runs only inside ${image}.`,
      cause instanceof Error ? cause.message : cause,
    );
    return 1;
  }

  const env = envNames.flatMap((name) => {
    const value = process.env[name];
    return value === undefined ? [] : [/** @type {const} */ ([name, value])];
  });
  console.log(`[${label}] ${image} · playwright ${playwrightArgs.join(' ')}`);
  const run = spawnSync(
    'docker',
    dockerRunArgs({
      root: ROOT,
      uid: process.getuid(),
      gid: process.getgid(),
      image,
      packageManager: pinnedPnpm(packageManager),
      env,
      playwrightArgs,
    }),
    { stdio: 'inherit' },
  );
  if (run.error) {
    console.error(`[${label}] docker run failed to start:`, run.error.message);
    return 1;
  }
  if (run.status === null) {
    console.error(`[${label}] docker run ended by signal ${run.signal}`);
    return 1;
  }
  return run.status;
}
