import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

import { visualImpact } from './lib/visualImpact.mjs';

const gate = resolve('scripts/visual-preflight.mjs');
const zero = '0'.repeat(40);
const update = (id, old = zero) => `refs/heads/topic ${id} refs/heads/topic ${old}\n`;

function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'visual-preflight-'));
  t.onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const write = (file, content) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), content);
  };
  const commit = (file, content = 'changed') => {
    write(file, content);
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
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
  const base = commit(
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
  git('update-ref', 'refs/remotes/origin/main', base);
  function run(args, input, extra) {
    return spawnSync(process.execPath, [gate, ...args], {
      cwd,
      input,
      encoding: 'utf8',
      env: { ...env, ...extra },
    });
  }
  return {
    git,
    write,
    commit,
    base,
    scope: () => JSON.parse(run([]).stdout).scope,
    push: (input) => run(['--pre-push'], input).status,
    compare: (scope, fail, extra) =>
      run(['--run'], '', { SCOPE: scope, FAIL: fail, ...extra }).status,
    localPush: () => {
      git('init', '--bare', '-q', '.git/local-remote');
      write('.git/hooks/pre-push', `#!/bin/sh\nexec "${process.execPath}" "${gate}" --pre-push\n`);
      chmodSync(join(cwd, '.git/hooks/pre-push'), 0o755);
      return () =>
        spawnSync('git', ['push', '.git/local-remote', 'HEAD:refs/heads/test'], { cwd, env })
          .status;
    },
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

describe('isolated visual preflight', { timeout: 30_000 }, () => {
  test('checks every outgoing commit, including new refs and an earlier visual change below a docs tip', (t) => {
    const repo = repository(t);
    const docs = repo.commit('docs/design.md');
    const visual = repo.commit('e2e/visual/layout.spec.ts');
    const tip = repo.commit('README.md');
    const push = repo.localPush();
    expect(push()).toBe(1);
    expect(repo.push(update(docs) + update(zero, tip))).toBe(0);
    expect(repo.push(update(docs) + update(tip, visual))).toBe(1);
    expect(repo.scope()).toBe('targeted');
    expect(repo.compare('targeted')).toBe(0);
    expect(push()).toBe(0);
    expect(repo.compare('targeted', 'exit')).toBe(0);
    expect(repo.push(update(tip))).toBe(0);
    expect(repo.push(update(tip, visual))).toBe(0);
    expect(repo.push(update(visual))).toBe(1);
    expect(repo.push(update(docs, tip))).toBe(1);
    repo.git('update-ref', 'refs/remotes/origin/main', docs);
    expect(repo.push(update(tip))).toBe(1);
  });

  test('shared inputs require full evidence, never a dirty checkout or partial, failed or stale run', (t) => {
    const repo = repository(t);
    const tip = repo.commit('playwright.visual.config.ts');
    expect(repo.compare('full', 'browser')).toBe(1);
    expect(repo.push(update(tip))).toBe(1);
    expect(repo.compare('full', undefined, { DOCKER_DEFAULT_PLATFORM: 'linux/amd64' })).toBe(0);
    expect(repo.push(update(tip))).toBe(1);
    expect(repo.compare('full')).toBe(0);
    expect(repo.push(update(tip))).toBe(0);
    for (const fail of ['exit', 'partial', 'skip', 'dirty']) {
      repo.commit('docs/change.md', fail);
      expect(repo.compare('full', fail)).toBe(1);
      expect(repo.push(update(repo.git('rev-parse', 'HEAD')))).toBe(1);
    }
    repo.write('unexpected.ts', 'still dirty');
    expect(repo.compare('full')).toBe(1);
    expect(repo.push(update(tip))).toBe(0);
  });

  test('isolated admin routes target both consumers; shared config, deletions and unknown changes escalate', (t) => {
    const repo = repository(t);
    repo.commit('e2e/visual/admin.spec.ts');
    repo.commit('e2e/visual/journeys.spec.ts');
    repo.commit('packages/web/src/routes/admin/AdminShell.css');
    expect(repo.scope()).toBe('targeted');
    repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    for (const file of [
      'playwright.visual.config.ts',
      'e2e/visual/capture.ts',
      'packages/web/src/theme/tokens.css',
      'unknown',
    ]) {
      repo.commit(file);
      expect(repo.scope()).toBe('full');
      repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    }
    repo.write('docs/other.md', 'initial');
    repo.git('mv', 'e2e/visual/layout.spec.ts', 'docs/moved.md');
    repo.commit('docs/other.md');
    expect(repo.scope()).toBe('full');
  });
});
