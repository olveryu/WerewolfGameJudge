import { execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';

import { gitFixture } from './lib/gitFixture.mjs';
import { viewingPlan } from './lib/viewingReplay.mjs';

const repository = gitFixture(({ write, git }) => {
  write('packages/web/src/example.ts', 'clean');
  git('add', '.');
  git('commit', '-qm', 'original');
});

test('pins staged, edited and untracked inputs and refuses drift even under the same HEAD', (t) => {
  const { cwd, env } = repository(t);
  const snapshot = new URL('./lib/visualSnapshot.mjs', import.meta.url).href;
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import assert from 'node:assert/strict';
    import { writeFileSync } from 'node:fs';
    import { execFileSync } from 'node:child_process';
    import { pinSource } from '${snapshot}';
    const file = 'packages/web/src/example.ts';
    const clean = pinSource('HEAD');
    assert.deepEqual(pinSource('WORKTREE').source, clean.source);
    writeFileSync(file, 'staged');
    execFileSync('git', ['add', file]);
    const staged = pinSource('WORKTREE');
    assert.notEqual(clean.source.inputDigest, staged.source.inputDigest);
    writeFileSync(file, 'edited');
    assert.throws(staged.verify, /changed/);
    const edited = pinSource('WORKTREE');
    writeFileSync('packages/web/font.woff2', 'font');
    assert.throws(edited.verify, /changed/);
    const untracked = pinSource('WORKTREE');
    writeFileSync('packages/web/font.woff2', 'another');
    assert.throws(untracked.verify, /changed/);
    clean.verify();
  `,
    ],
    { cwd, env },
  );
});

test('derives both viewers without changing catalogue entries and rejects missing or duplicate starts', () => {
  const catalogue = ['avalon', 'secrethitler'].map((group) => ({
    group,
    scene: 'viewing',
    link: `/preview/?game=${group}&phase=viewing&viewer=host`,
  }));
  const rows = viewingPlan(catalogue, true);
  const first = rows.filter(({ viewed }) => viewed.length === 1);
  expect(first.map(({ state, viewed }) => viewed.includes(state.seat))).toEqual([true, false]);
  expect(() => viewingPlan(catalogue.slice(1), true)).toThrow(/avalon/);
  expect(() => viewingPlan([...catalogue, catalogue[0]], true)).toThrow(/duplicate/);
});
