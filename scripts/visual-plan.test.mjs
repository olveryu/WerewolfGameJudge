import { execFileSync } from 'node:child_process';
import { globSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, expect } from 'vitest';
import { gitFixture } from './lib/gitFixture.mjs';
import { selectScenes, visualSelection } from './lib/visualImpact.mjs';
import { compareChanges, repository, visualWorkflow } from './lib/visualPlan.mjs';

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

const head = 'a'.repeat(40),
  base = 'b'.repeat(40);
const response = {
  base_commit: { sha: base },
  merge_base_commit: { sha: base },
  status: 'ahead',
  ahead_by: 1,
  behind_by: 0,
  total_commits: 1,
  commits: [{ sha: head }],
  files: [
    {
      status: 'renamed',
      previous_filename: 'packages/web/src/theme/fonts.css',
      filename: 'docs/new.md',
    },
    { status: 'removed', filename: 'e2e/visual/layout.spec.ts' },
  ],
};
const compare = (overrides = {}, ref = 'main') =>
  compareChanges(head, ref, () => ({
    status: 0,
    stdout: JSON.stringify({ ...response, ...overrides }),
  }));
test('retains both rename paths and removals and pins the resolved main SHA', () => {
  const result = compare();
  expect(result).toEqual({
    base,
    reason: null,
    changes: ['docs/new.md', 'e2e/visual/layout.spec.ts', 'packages/web/src/theme/fonts.css'],
  });
  expect(visualSelection('Auto', '', result.changes, inventory).scope).toBe('full');
  expect(compare({}, base)).toEqual(result);
  expect(compare({}, 'c'.repeat(40)).reason).toMatch(/base/);
  expect(
    compare({
      status: 'identical',
      ahead_by: 0,
      total_commits: 0,
      commits: [],
      files: [],
      base_commit: { sha: head },
      merge_base_commit: { sha: head },
    }),
  ).toEqual({ base: head, reason: null, changes: [] });
});
test('rejects incomplete, ambiguous or mismatched comparisons instead of interpreting them as a skip', () => {
  const files = Array.from({ length: 300 }, (_, i) => ({
    status: 'modified',
    filename: `docs/${i}.md`,
  }));
  expect(compare({ files: files.slice(1) }).changes).toHaveLength(299);
  expect(compare({ files }).reason).toMatch(/300/);
  for (const input of [
    { files: undefined },
    { files: [] },
    { truncated: true },
    { base_commit: null },
    { commits: [] },
    { commits: [{ sha: base }] },
    { total_commits: 2 },
    { files: [{ status: 'renamed', filename: 'docs/a.md' }] },
    { files: [response.files[0], response.files[0]] },
  ]) {
    expect(compare(input).reason).toBeTruthy();
  }
  expect(compareChanges(head, 'main', () => ({ status: 0, stdout: '{' })).reason).toMatch(/JSON/);
  expect(compareChanges(head, 'main', () => ({ error: { code: 'ETIMEDOUT' } })).reason).toMatch(
    /timed out/,
  );
  expect(() =>
    compareChanges(head, 'main', () => {
      throw new TypeError('internal');
    }),
  ).toThrow('internal');
});

const fixture = gitFixture(({ write, git }) => {
  write('.gitignore', 'node_modules/\n');
  write('e2e/visual/layout.spec.ts', 'fixture');
  const tests = [
    'visual-390',
    'visual-390',
    'visual-390',
    'visual-viewports',
    'visual-webkit-iphone',
  ].map((project, i) => ({ file: 'e2e/visual/layout.spec.ts', project, id: String(i) }));
  write(
    'node_modules/@playwright/test/cli.js',
    `process.stdout.write(${JSON.stringify(JSON.stringify(tests))})`,
  );
  write(
    '../gh',
    `#!/bin/sh
echo "$2" >> ../requests
if [ -f ../response ]; then cat ../response; else exit 1; fi
`,
  );
  git('add', '.');
  git('commit', '-qm', 'fixture');
});
function build(t, options = {}, comparison) {
  const { cwd, root, write, git, env } = fixture(t);
  const checkout = git('rev-parse', 'HEAD');
  const summary = join(root, 'summary');
  if (comparison)
    write(
      '../response',
      JSON.stringify({ ...response, commits: [{ sha: checkout }], ...comparison }),
    );
  execFileSync(process.execPath, [resolve('scripts/visual-ci.mjs'), 'build'], {
    cwd,
    env: {
      ...env,
      GITHUB_REPOSITORY: repository,
      GITHUB_WORKFLOW_REF: `${repository}/${visualWorkflow}@refs/heads/preview`,
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      MODE: 'Auto',
      GITHUB_SHA: checkout,
      GITHUB_OUTPUT: join(root, 'output'),
      GITHUB_STEP_SUMMARY: summary,
      GITHUB_RUN_ID: '1',
      GITHUB_RUN_ATTEMPT: '1',
      ...options,
    },
  });
  const requests = join(root, 'requests');
  return {
    checkout,
    summary: readFileSync(summary, 'utf8'),
    request: existsSync(requests) ? readFileSync(requests, 'utf8').trim() : null,
    plan: JSON.parse(readFileSync(join(cwd, 'visual-plan.json'), 'utf8')).plan,
  };
}
test('manual Auto queries main against the checkout; a failed request explicitly expands to Full', (t) => {
  const selected = build(
    t,
    {},
    { files: [{ status: 'modified', filename: 'e2e/visual/layout.spec.ts' }] },
  );
  expect(selected.request).toBe(`repos/${repository}/compare/main...${selected.checkout}`);
  expect(selected.plan).toMatchObject({ base, scope: 'targeted' });
  expect(selected.summary).toContain(base);
  const failed = build(t);
  expect(failed.plan.scope).toBe('full');
  expect(failed.summary).toContain('Compare API request failed; expanded to Full');
}, 15000);
test('Target and Full bypass Compare; update and reusable callers cannot narrow coverage', (t) => {
  for (const options of [
    { MODE: 'Target', TARGET: 'layout' },
    { MODE: 'Full' },
    { UPDATE: 'true' },
    { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/ci.yml@refs/heads/main` },
  ]) {
    const { request, plan } = build(t, options);
    expect(request).toBeNull();
    expect(plan.scope).toBe(options.MODE === 'Target' ? 'targeted' : 'full');
  }
}, 30000);
