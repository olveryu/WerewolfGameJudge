import assert from 'node:assert/strict';
import { test } from 'vitest';

import { dockerRunArgs, pinnedPnpm, playwrightImageFor } from './lib/playwrightImage.mjs';
import { parsePlaywrightImageArgs } from './playwright-image.mjs';

test('forwards CI, GITHUB_ACTIONS and the listed variables, and keeps the Playwright arguments', () => {
  assert.deepEqual(
    parsePlaywrightImageArgs(
      ['--pass-env', 'E2E_BUNDLE_RUN_ID,E2E_BUNDLE_SHARD', '--', 'test', 'a.spec.ts', '--', 'x'],
      { E2E_BUNDLE_RUN_ID: '1', E2E_BUNDLE_SHARD: '' },
    ),
    {
      envNames: ['CI', 'GITHUB_ACTIONS', 'E2E_BUNDLE_RUN_ID', 'E2E_BUNDLE_SHARD'],
      playwrightArgs: ['test', 'a.spec.ts', '--', 'x'],
    },
  );
});

test('fails on a listed variable that is not set', () => {
  assert.throws(
    () => parsePlaywrightImageArgs(['--pass-env', 'THUMB_MODE', '--', 'test'], {}),
    /--pass-env names not set: THUMB_MODE/,
  );
});

test('fails on a missing separator, empty Playwright arguments, unknown flags and bad names', () => {
  assert.throws(() => parsePlaywrightImageArgs(['test'], {}), /expected `--`/);
  assert.throws(() => parsePlaywrightImageArgs(['--'], {}), /no Playwright arguments/);
  assert.throws(() => parsePlaywrightImageArgs(['--env', 'A', '--', 'test'], { A: '' }));
  assert.throws(
    () => parsePlaywrightImageArgs(['--pass-env', 'a-b', '--', 'test'], {}),
    /invalid --pass-env name/,
  );
});

test('runs the installed Playwright version and pinned pnpm in the image, as the caller', () => {
  assert.equal(playwrightImageFor('1.2.3'), 'mcr.microsoft.com/playwright:v1.2.3-noble');
  assert.throws(() => pinnedPnpm('pnpm@^10'), /must pin pnpm@x\.y\.z/);
  const args = dockerRunArgs({
    root: '/repo',
    uid: 1001,
    gid: 118,
    image: 'img',
    packageManager: 'pnpm@10.32.1',
    env: [['CI', 'true']],
    playwrightArgs: ['test', 'a.spec.ts'],
  });
  assert.deepEqual(args.slice(args.indexOf('--user'), args.indexOf('--user') + 2), [
    '--user',
    '1001:118',
  ]);
  assert.ok(args.includes('CI=true'));
  for (const flag of ['--rm', '--network=host', '--ipc=host', '--init'])
    assert.ok(args.includes(flag), flag);
  assert.deepEqual(args.slice(args.indexOf('img') - 4, args.indexOf('img') + 1), [
    '-v',
    '/repo:/repo',
    '-w',
    '/repo',
    'img',
  ]);
  assert.match(args.at(-4) ?? '', /pnpm@10\.32\.1 && .* pnpm exec playwright "\$@"$/);
  assert.deepEqual(args.slice(-2), ['test', 'a.spec.ts']);
  assert.ok(!args.includes('--tmpfs'));
});

test('isolates both root and workspace dependencies before running Playwright on macOS', () => {
  const args = dockerRunArgs({
    root: '/repo',
    uid: 503,
    gid: 20,
    image: 'img',
    packageManager: 'pnpm@10.32.1',
    macWorkspaces: ['packages/web', 'packages/api-worker', 'packages/game-engine'],
    env: [],
    playwrightArgs: ['test', '--grep', 'home | login'],
  });
  assert.deepEqual(
    args.filter((_, index) => args[index - 1] === '--tmpfs').map((mount) => mount.split(':')[0]),
    ['/repo/packages/api-worker', '/repo/packages/game-engine', '/repo/packages/web/node_modules'],
  );
  assert.ok(args.includes('/repo:/project-source:ro'));
  assert.match(
    args.at(-5) ?? '',
    /--exclude=\.wrangler .*packages\/api-worker packages\/game-engine/,
  );
  assert.equal(
    args[args.indexOf('--mount') + 1],
    'type=volume,dst=/repo/node_modules,volume-nocopy',
  );
  assert.ok(args.includes('--rm'));
  const init = args.indexOf('init-dependencies');
  assert.match(args[init - 1], /chown .* && exec setpriv .*--clear-groups --no-new-privs/);
  assert.deepEqual(args.slice(init + 1, init + 4), ['503', '20', 'bash']);
  assert.match(
    args.at(-5) ?? '',
    /pnpm install --store-dir \/tmp\/[^ ]+ --frozen-lockfile && pnpm exec playwright "\$@"$/,
  );
  assert.deepEqual(args.slice(-3), ['test', '--grep', 'home | login']);
});
