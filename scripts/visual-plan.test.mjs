import { globSync } from 'node:fs';
import { test, expect } from 'vitest';
import { selectScenes, visualSelection } from './lib/visualImpact.mjs';
import { repository, verifiedAncestor, visualWorkflow } from './lib/visualPlan.mjs';

const inventory = globSync('e2e/{specs,visual}/*.spec.ts');
test('narrows only fully owned files and keeps shared consumers', () => {
  const file = 'e2e/visual/stages.spec.ts';
  const scenes = ['avalon', 'decrypto'].map((owner) => ({ file, owner }));
  const plan = visualSelection('Target', 'decrypto', [], inventory);
  expect(plan.specs).toContain(file);
  expect(selectScenes({ ...plan, specs: [file] }, scenes)).toEqual([scenes[1]]);
  expect(selectScenes({ ...plan, specs: [file] }, [...scenes, { file, owner: null }])).toHaveLength(
    3,
  );
  const auto = (...changes) => visualSelection('Auto', '', changes, inventory);
  expect(auto('packages/web/src/games/decrypto/room/a.ts')).toEqual(plan);
  expect(
    auto('packages/web/src/games/decrypto/a.ts', 'packages/web/src/features/room/x.ts').owners,
  ).toEqual([]);
  expect(auto('packages/web/src/theme/fonts.css').scope).toBe('full');
  expect(auto('docs/help.md').scope).toBe('skip');
  expect(() => visualSelection('Target', '--grep .*', [], inventory)).toThrow();
});
test('incremental evidence needs a matching attempt, full comparison, ancestor and environment', () => {
  const head = 'a'.repeat(40),
    base = 'b'.repeat(40);
  const repo = { full_name: repository };
  const run = {
    repository: repo,
    head_repository: repo,
    event: 'workflow_dispatch',
    path: visualWorkflow,
    conclusion: 'success',
    head_sha: base,
    id: 1,
    run_attempt: 2,
  };
  const job = {
    run_id: 1,
    run_attempt: 2,
    head_sha: base,
    conclusion: 'success',
    steps: [{ name: 'Verified full visual comparison', conclusion: 'success' }],
  };
  const check = (overrides, ancestor = base, env = () => 1) =>
    verifiedAncestor(head, run, [{ ...job, ...overrides }], () => ancestor, env);
  expect(check({})).toBe(base);
  expect(check({ steps: [] })).toBeNull();
  expect(check({ run_attempt: 1 })).toBeNull();
  expect(check({}, head)).toBeNull();
  expect(check({}, base, (x) => x)).toBeNull();
});
