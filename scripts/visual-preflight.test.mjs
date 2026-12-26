import { spawnSync } from 'node:child_process';
import { globSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

import { gitFixture } from './lib/gitFixture.mjs';
import { affectsGenerator } from './lib/preflight.mjs';
import { visualImpact } from './lib/visualImpact.mjs';

const gate = resolve('scripts/visual-preflight.mjs');

const copyRepository = gitFixture(({ git, write }) => {
  write('.gitignore', 'test-results/\nnode_modules/\n');
  write('e2e/visual/layout.spec.ts', 'original');
  write('e2e/visual/rooms.spec.ts', 'original');
  write('e2e/specs/playground.spec.ts', 'original');
  write(
    'node_modules/@playwright/test/cli.js',
    `
    const fs = require('node:fs');
    if (process.env.FAIL === 'browser') process.exit(1);
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify({
      stats: {expected:1, skipped:0, flaky:0, unexpected:0}, errors:[], suites:[{file:'playground.spec.ts'}],
    }));
  `,
  );
  write(
    'scripts/e2e-visual.mjs',
    `
    import { mkdirSync, writeFileSync } from 'node:fs';
    import { strict as assert } from 'node:assert';
    const args = process.argv.slice(2);
    assert.deepEqual(args, [
      ...(process.env.SCOPE === 'targeted' ? ['e2e/visual/layout\\\\.spec\\\\.ts$'] : []),
      '--workers=1', '--forbid-only', '--retries=0', '--update-snapshots=none', '--reporter=list,json',
    ]);
    if (process.env.FAIL === 'exit') process.exit(1);
    if (process.env.FAIL === 'dirty') writeFileSync('unexpected.ts','dirty');
    mkdirSync('test-results', { recursive: true });
    writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify({
      stats: { expected: 2, skipped: process.env.FAIL === 'skip' ? 1 : 0, flaky: 0, unexpected: 0 },
      errors: [], suites: process.env.FAIL === 'partial' ? [{file:'rooms.spec.ts'}] :
        [{file:'layout.spec.ts'}, {file:'rooms.spec.ts'}],
    }));
  `,
  );
  git('add', '.');
  git('commit', '-qm', 'fixture');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
});

function repository(t) {
  const { cwd, env, git, write } = copyRepository(t);
  const commit = (file, content = 'changed') => {
    write(file, content);
    git('add', '.');
    git('commit', '-qm', 'fixture');
  };
  function run(args, extra) {
    return spawnSync(process.execPath, [gate, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...env, ...extra },
    });
  }
  return {
    git,
    write,
    commit,
    scope: () => JSON.parse(run([]).stdout).scope,
    compare: (scope, fail, mode = '--run') => run([mode], { SCOPE: scope, FAIL: fail }).status,
  };
}

test('maps isolated, shared and global changes to actual consumers', () => {
  const inventory = globSync('e2e/{visual,specs}/*.spec.ts');
  const plan = (...changes) => visualImpact(changes, inventory);
  expect(plan('docs/a.md', 'packages/api-worker/src/platform/observability/logger.ts')).toEqual({
    scope: 'skip',
    groups: [],
    journeys: [],
    specs: [],
  });
  const game = plan('packages/web/src/games/avalon/room/AvalonRoomScreen.tsx');
  expect(game.scope).toBe('targeted');
  expect(game.groups).toEqual(['avalon', 'ui-home']);
  expect(
    plan(
      'packages/web/src/theme/tokens.css',
      'packages/web/src/games/avalon/room/AvalonRoomScreen.tsx',
    ).groups,
  ).toEqual(['*']);
  expect(game.journeys).toContain('e2e/specs/avalon.spec.ts');
  expect(game.specs).toEqual(
    expect.arrayContaining(['e2e/visual/rooms.spec.ts', 'e2e/visual/viewports.spec.ts']),
  );
  expect(game.specs).not.toContain('e2e/visual/admin.spec.ts');
  for (const file of [
    'features/room/components/RoomSeatBoard.css',
    'components/AppDialog.tsx',
    'features/room/hooks/useRoomLayout.ts',
  ]) {
    const shared = plan(`packages/web/src/${file}`);
    expect(shared.scope).toBe('targeted');
    expect(shared.specs).toEqual(
      expect.arrayContaining([
        'e2e/visual/layout.spec.ts',
        'e2e/visual/decrypto.spec.ts',
        'e2e/visual/stages.spec.ts',
      ]),
    );
    expect(shared.journeys).toContain('e2e/specs/playground.spec.ts');
  }
  expect(plan('e2e/helpers/reachability.ts', 'e2e/visual/admin.spec.ts').specs).toEqual([
    'e2e/visual/admin.spec.ts',
    'e2e/visual/layout.spec.ts',
    'e2e/visual/viewports.spec.ts',
  ]);
  expect(plan('packages/web/src/theme/tokens.css', 'e2e/visual/rooms.spec.ts').scope).toBe('full');
});

test('ordinary pushes keep engineering checks independent of browser and visual diagnostics', (t) => {
  const hook = readFileSync('.husky/pre-push', 'utf8');
  expect(hook).toContain('node scripts/preflight.mjs --hook');
  expect(hook).not.toMatch(/visual-preflight|playwright|docker|test:all|e2e:/i);
  const { git, write, env, cwd, root } = copyRepository(t);
  git('init', '--bare', '-q', '../remote');
  git('remote', 'add', 'origin', '../remote');
  write('.git/hooks/pre-push', `#!/bin/sh\nnode "${resolve('scripts/preflight.mjs')}" --hook\n`);
  write(
    '../corepack',
    `#!/bin/sh
echo "$*" >> "$HOME/log"
if [ "$2" = "--version" ]; then echo 10; fi
if [ "$3" = "knip" ] && [ -e "$HOME/reject" ]; then exit 1; fi
`,
  );
  const push = (...refs) => git('push', '-q', 'origin', ...refs);
  const checks = () =>
    readFileSync(`${root}/log`, 'utf8')
      .split('\n')
      .filter((line) => line.includes('knip')).length;
  write('../reject', 'fail');
  expect(() => push('main')).toThrow();
  expect(git('ls-remote', 'origin')).toBe('');
  rmSync(`${root}/reject`);
  const check = () =>
    spawnSync(process.execPath, [resolve('scripts/preflight.mjs')], { cwd, env, encoding: 'utf8' });
  const result = check();
  expect(result.status, result.stderr).toBe(0);
  git('tag', '-a', 'same', '-m', 'same');
  push('main', 'same');
  expect(checks()).toBe(2);
  push(':refs/tags/same');
  expect(checks()).toBe(3);
  git('commit', '--allow-empty', '-qm', 'new head');
  push('main');
  expect(checks()).toBe(4);
  expect(git('ls-remote', 'origin', 'main')).toContain(git('rev-parse', 'HEAD'));
}, 30_000);

test('registration inputs and unknown files take precedence over isolated changes', () => {
  expect(affectsGenerator(['docs/design.md', 'packages/web/src/routes/admin/Admin.css'])).toBe(
    false,
  );
  for (const file of [
    'docs/README.md',
    'docs/catalogues/README.md',
    'packages/web/preview/previewGames.ts',
    'unknown',
  ]) {
    expect(affectsGenerator(['docs/design.md', file])).toBe(true);
  }
});

describe('optional visual diagnostics', { timeout: 30_000 }, () => {
  test('plans across commits without running comparisons or caching previous results', (t) => {
    const repo = repository(t);
    repo.commit('docs/design.md');
    expect(repo.scope()).toBe('skip');
    repo.commit('e2e/visual/layout.spec.ts');
    repo.commit('README.md');
    expect(repo.scope()).toBe('targeted');
    expect(repo.compare('targeted')).toBe(0);
    expect(repo.compare('targeted', 'exit')).toBe(1);
    repo.write('docs/edit.md', 'uncommitted');
    expect(repo.compare('targeted')).toBe(1);
    expect(repo.compare('targeted', undefined, '--worktree')).toBe(0);
  });

  test('explicit diagnostics still fail on browser errors and incomplete comparisons', (t) => {
    const repo = repository(t);
    repo.commit('playwright.visual.config.ts');
    expect(repo.compare('full', 'browser')).toBe(1);
    expect(repo.compare('full')).toBe(0);
    for (const fail of ['exit', 'partial', 'skip', 'dirty']) {
      expect(repo.compare('full', fail)).toBe(1);
    }
  });

  test('isolated admin routes target both consumers; shared config, deletions and unknown changes escalate', (t) => {
    const repo = repository(t);
    repo.write('e2e/visual/admin.spec.ts', 'fixture');
    repo.write('e2e/visual/journeys.spec.ts', 'fixture');
    repo.commit('packages/web/src/routes/admin/AdminShell.css');
    expect(repo.scope()).toBe('targeted');
    repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    for (const file of [
      'playwright.visual.config.ts',
      'e2e/visual/capture.ts',
      'packages/web/src/theme/tokens.css',
      'unknown',
    ]) {
      expect(visualImpact([file], ['e2e/visual/layout.spec.ts']).scope).toBe('full');
    }
    repo.write('docs/other.md', 'initial');
    repo.git('mv', 'e2e/visual/layout.spec.ts', 'docs/moved.md');
    repo.commit('docs/other.md');
    expect(repo.scope()).toBe('full');
  });
});
