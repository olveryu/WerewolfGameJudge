import { spawnSync } from 'node:child_process';
import { globSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

import { gitFixture } from './lib/gitFixture.mjs';
import { affectsGenerator, relatedSuites } from './lib/preflight.mjs';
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

test('keeps runtime fixtures under test directories in the consumer plan', () => {
  const inventory = globSync('e2e/{visual,specs}/*.spec.ts');
  const harness = 'packages/web/src/games/werewolf/room/__tests__/harness';
  const unit = 'packages/web/src/__tests__/gamePreview.test.tsx';
  expect(visualImpact([unit], inventory).scope).toBe('skip');
  for (const name of ['engineGame', 'engineNight', 'nightScenes']) {
    const plan = visualImpact([unit, `${harness}/${name}.ts`], inventory);
    expect(plan.groups).toContain('werewolf');
    expect(plan.journeys).toContain('e2e/specs/playground.spec.ts');
    expect(plan.specs).toContain('e2e/visual/rooms.spec.ts');
  }
  for (const file of [
    'packages/game-engine/src/platform/engine/__tests__/engineDriver.ts',
    'packages/web/src/__tests__/unknown.test.data.ts',
    'packages/web/src/__tests__/gamePreview.test.tsx.json',
  ]) {
    expect(visualImpact([file], inventory)).toMatchObject({ scope: 'full', groups: ['*'] });
  }
});

test('keeps unmapped games full and distinguishes disabled templates from runnable journeys', () => {
  const journey = 'e2e/specs/demoproto.spec.ts';
  const consumer = 'packages/game-engine/src/games/demoproto/engine.ts';
  const inventory = ['e2e/visual/layout.spec.ts', 'e2e/specs/playground.spec.ts'];
  expect(visualImpact([consumer], [...inventory, `${journey}.tmpl`])).toMatchObject({
    scope: 'full',
    groups: ['*'],
    journeys: [inventory[1]],
    uncoveredGames: ['demoproto'],
  });
  const enabled = visualImpact([consumer], [...inventory, journey]);
  expect(enabled).toMatchObject({
    scope: 'full',
    groups: ['*'],
    journeys: [journey, inventory[1]],
  });
  expect(enabled.uncoveredGames).toBeUndefined();
});

test('missing required journeys take precedence over retirement in either change order', () => {
  const removed = 'e2e/specs/avalon.spec.ts';
  const consumer = 'packages/web/src/games/avalon/room/avalonRoomAdapter.ts';
  const inventory = globSync('e2e/{visual,specs}/*.spec.ts').filter((file) => file !== removed);
  for (const changes of [[removed, consumer], [consumer, removed], [consumer]]) {
    const plan = visualImpact(changes, inventory);
    expect(plan.missingJourneys).toEqual([removed]);
    expect(plan.journeys).not.toContain(removed);
    expect(plan.retiredJourneys).toBeUndefined();
  }
  const retirement = visualImpact([removed], inventory);
  expect(retirement.retiredJourneys).toEqual([removed]);
  expect(retirement.missingJourneys).toBeUndefined();
  expect(retirement.journeys).toEqual([]);
});

test('reports retired journeys separately from deleted visual references', () => {
  const removed = 'e2e/specs/old.spec.ts';
  const inventory = ['e2e/visual/layout.spec.ts', 'e2e/specs/playground.spec.ts'];
  expect(visualImpact([removed], inventory)).toMatchObject({
    retiredJourneys: [removed],
    journeys: [],
  });
  expect(visualImpact([removed, 'e2e/visual/old.spec.ts'], inventory)).toMatchObject({
    retiredJourneys: [removed],
    scope: 'full',
    specs: ['e2e/visual/layout.spec.ts'],
    journeys: ['e2e/specs/playground.spec.ts'],
  });
});

test('ordinary pushes keep engineering checks independent of browser and visual diagnostics', (t) => {
  const hook = readFileSync('.husky/pre-push', 'utf8');
  expect(hook).toContain('node scripts/preflight.mjs --hook');
  expect(hook).not.toMatch(/visual-preflight|playwright|docker|test:all|e2e:/i);
  const { git, write, env, cwd, root } = copyRepository(t);
  const turbo = JSON.parse(readFileSync('turbo.json', 'utf8'));
  const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
  write(
    'turbo.json',
    JSON.stringify({ tasks: { '//#preflight:static': turbo.tasks['//#preflight:static'] } }),
  );
  write(
    'package.json',
    JSON.stringify({
      name: 'fixture',
      packageManager,
      scripts: { 'preflight:static': 'echo static' },
    }),
  );
  write('pnpm-workspace.yaml', "packages: ['packages/*']\n");
  write('pnpm-lock.yaml', "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
  write('.gitignore', 'node_modules/\n.turbo/\n');
  git('add', '.');
  git('commit', '-qm', 'static task');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('init', '--bare', '-q', '../remote');
  git('remote', 'add', 'origin', '../remote');
  write('.git/hooks/pre-push', `#!/bin/sh\nnode "${resolve('scripts/preflight.mjs')}" --hook\n`);
  write(
    '../corepack',
    `#!/bin/sh
if [ "$2" = "--version" ]; then echo 10; exit 0; fi
if [ "$3" = "turbo" ]; then
  shift 3
  exec "${resolve('node_modules/.bin/turbo')}" "$@"
fi
shift
exec pnpm "$@"
`,
  );
  write(
    '../pnpm',
    `#!/bin/sh
echo "$*" >> "$HOME/log"
if [ -e "$HOME/reject" ]; then exit 1; fi
`,
  );
  const push = (...refs) => git('push', '-q', 'origin', ...refs);
  const checks = () =>
    readFileSync(`${root}/log`, 'utf8')
      .split('\n')
      .filter((line) => line.includes('preflight:static')).length;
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

test('read-only plan includes dirty inputs and explains explicit and inferred tests', (t) => {
  const { write, cwd, env } = copyRepository(t);
  write('../corepack', '#!/bin/sh\nexit 99\n');
  write('scripts/new-game.test.mjs', '');
  write('scripts/example.test.mjs', '');
  write('.prettierrc.json', '{}');
  const plan = (extra) =>
    spawnSync(process.execPath, [resolve('scripts/preflight.mjs'), '--plan', extra], {
      cwd,
      env,
      encoding: 'utf8',
    });
  const result = plan('scripts/example.test.mjs');
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    dirty: true,
    executed: false,
    related: [{ owner: 'root', paths: ['scripts/example.test.mjs', 'scripts/new-game.test.mjs'] }],
    reasons: expect.arrayContaining([
      { test: 'scripts/example.test.mjs', because: 'explicit' },
      { test: 'scripts/new-game.test.mjs', because: '.prettierrc.json' },
    ]),
  });
  expect(plan('missing').status).not.toBe(0);
});

test('scoped preflight selects one ESLint path from the whole branch and propagates failure', (t) => {
  const { git, write, cwd, env, root } = copyRepository(t);
  write('eslint.config.mjs', 'export default []');
  write('scripts/lint.test.mjs', '');
  write('scripts/new-game.test.mjs', '');
  git('add', '.');
  git('commit', '-qm', 'baseline');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(
    '../corepack',
    `#!/bin/sh
shift
echo "$*" >> "$HOME/log"
if [ "$1 $2" = "$REJECT" ]; then exit 1; fi
`,
  );
  function check(reject = '') {
    write('../log', '');
    const result = spawnSync(process.execPath, [resolve('scripts/preflight.mjs')], {
      cwd,
      env: { ...env, REJECT: reject },
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(reject ? 1 : 0);
    const commands = readFileSync(`${root}/log`, 'utf8').trim().split('\n');
    const lint = commands.filter((command) => /^(run lint|exec eslint)\b/.test(command));
    if (reject) expect(commands.at(-1)).toBe(lint[0]);
    return { lint, format: commands.filter((command) => command.startsWith('exec prettier')) };
  }
  write('ordinary.ts', 'export const value = 1');
  git('add', 'ordinary.ts');
  git('commit', '-qm', 'ordinary change');
  const incremental = ['exec eslint --no-warn-ignored ./ordinary.ts'];
  expect(check().lint).toEqual(incremental);
  expect(check('exec eslint').lint).toEqual(incremental);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('rm', '-q', 'eslint.config.mjs');
  git('commit', '-qm', 'delete config');
  expect(check()).toEqual({ lint: ['run lint'], format: [] });
  write('renamed.mjs', 'export default []');
  git('add', 'renamed.mjs');
  git('commit', '-qm', 'rename destination');
  write('ordinary.ts', 'export const value = 2');
  git('commit', '-qam', 'later source change');
  expect(check()).toEqual({
    lint: ['run lint'],
    format: ['exec prettier --ignore-unknown --check ./ordinary.ts ./renamed.mjs'],
  });
  expect(check('run lint').lint).toEqual(['run lint']);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('mv', 'renamed.mjs', 'eslint.config.mjs');
  git('commit', '-qm', 'restore config');
  expect(check().lint).toEqual(['run lint']);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write('eslint.config.mjs', 'export default [{}]');
  git('commit', '-qam', 'edit config in place');
  expect(check().lint).toEqual(['run lint']);
}, 30_000);

test('source edits select importing tests, not unrelated or heavy suites', (t) => {
  const { git, write, cwd, env, root } = copyRepository(t);
  write('scripts/value.mjs', 'export const value = 1');
  write('scripts/importer.mjs', "export { value } from './value.mjs'");
  write(
    'scripts/consumer.test.mjs',
    "import {value} from './importer.mjs'; it('consumer',()=>expect(value).toBe(2))",
  );
  write('scripts/new-game.test.mjs', "it('generator',()=>{})");
  write('scripts/unrelated.test.mjs', "it('unrelated',()=>{throw Error('unrelated')})");
  write(
    'scripts/integration/heavy.test.mjs',
    "import '../value.mjs'; it('heavy',()=>{throw Error('heavy')})",
  );
  write('vitest.partition.config.ts', readFileSync('vitest.partition.config.ts', 'utf8'));
  write('vitest.config.ts', readFileSync('vitest.config.ts', 'utf8'));
  symlinkSync(resolve('node_modules/vitest'), `${cwd}/node_modules/vitest`, 'dir');
  git('add', '.');
  git('commit', '-qm', 'graph');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write('scripts/value.mjs', 'export const value = 2');
  git('commit', '-qam', 'source only');
  write(
    '../corepack',
    `#!/bin/sh
if [ "$3" = vitest ]; then
  shift 3
  exec node node_modules/vitest/vitest.mjs "$@" --reporter=json --outputFile="$HOME/result.json"
fi
`,
  );
  const result = spawnSync(process.execPath, [resolve('scripts/preflight.mjs')], {
    cwd,
    env,
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(readFileSync(`${root}/result.json`, 'utf8'));
  expect(report.testResults.map(({ name }) => name.split('/').pop()).sort()).toEqual([
    'consumer.test.mjs',
  ]);
}, 30_000);

test('routes engine sources across projects and adds file-based contracts', () => {
  const engine = 'packages/game-engine/src/games/catalog.ts';
  const suites = relatedSuites(
    [engine, 'packages/api-worker/migrations/change.sql'],
    ['packages/web/src/components/__tests__/scrollEdge.test.ts'],
  );
  expect([...suites.get('game-engine')]).toContain('src/games/catalog.ts');
  expect([...suites.get('api-worker')]).toContain('../game-engine/src/games/catalog.ts');
  expect([...suites.get('web')]).toEqual([
    '../game-engine/src/games/catalog.ts',
    'src/components/__tests__/scrollEdge.test.ts',
  ]);
  expect([...suites.get('')]).toEqual(
    expect.arrayContaining([engine, 'contracts/d1MigrationRules.contract.test.ts']),
  );
  expect(() => relatedSuites([], ['scripts/integration/new-game-audio.test.mjs'])).toThrow(
    'ordinary test',
  );
});

test('only generator inputs select the generator contract', () => {
  for (const file of [
    'docs/design.md',
    'packages/web/src/routes/admin/Admin.css',
    'packages/web/src/components/scrollEdge.ts',
    'scripts/release.mjs',
    'scripts/dev.mjs',
    'unknown',
  ]) {
    expect(affectsGenerator([file]), file).toBe(false);
  }
  for (const file of [
    'docs/README.md',
    'docs/catalogues/README.md',
    'packages/web/preview/previewGames.ts',
    'scripts/lib/new-game/templates/game/state.ts',
    'scripts/new-game.mjs',
    'packages/api-worker/migrations/0100_change.sql',
    'contracts/d1MigrationManifest.json',
  ]) {
    expect(affectsGenerator(['docs/design.md', file]), file).toBe(true);
  }
});

test('ordinary web and release edits do not add the generator suite', () => {
  const suites = relatedSuites(
    ['packages/web/src/components/scrollEdge.ts', 'scripts/release.mjs'],
    [],
  );
  expect([...suites.get('')]).toEqual(['scripts/release.mjs', 'scripts/release.test.mjs']);
  expect([...suites.get('web')]).toEqual(['src/components/scrollEdge.ts']);
});

describe('optional visual diagnostics', { timeout: 30_000 }, () => {
  test('fails with the missing path before starting any runner, but permits retirement alone', (t) => {
    const { cwd, env, write } = copyRepository(t);
    const run = () =>
      spawnSync(process.execPath, [gate, '--worktree'], { cwd, env, encoding: 'utf8' });
    rmSync(resolve(cwd, 'e2e/specs/playground.spec.ts'));
    expect(run().status).toBe(0);
    write('packages/web/src/theme/tokens.css', 'changed');
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Missing required journeys: e2e/specs/playground.spec.ts');
    expect(globSync('test-results/*.json', { cwd })).toEqual([]);
  });

  test('does not count an unstaged deletion as a runnable visual spec', (t) => {
    const { cwd, env } = copyRepository(t);
    rmSync(resolve(cwd, 'e2e/visual/layout.spec.ts'));
    const result = spawnSync(process.execPath, [gate, '--worktree'], {
      cwd,
      env,
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('visual=full');
    expect(result.stdout).not.toContain('layout.spec.ts');
  });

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
