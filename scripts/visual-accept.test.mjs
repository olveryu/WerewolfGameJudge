import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { test, expect } from 'vitest';
import { gitFixture } from './lib/gitFixture.mjs';
import { reviewImages, verifyReview } from './lib/playgroundReview.mjs';
import { repository, visualWorkflow } from './lib/visualPlan.mjs';
import { digest } from './lib/visualSnapshot.mjs';
import { artifactFor } from './lib/visualArtifacts.mjs';
import { applyApproved, validateApproval, verifyRun } from './visual-accept.mjs';
import { report } from './visual-report.mjs';
import { renderCIReview } from './visual-review.mjs';

const sha = 'a'.repeat(40);
const repo = { full_name: repository };
const run = {
  id: 2,
  run_attempt: 1,
  head_sha: sha,
  repository: repo,
  head_repository: repo,
  path: visualWorkflow,
  event: 'workflow_dispatch',
  status: 'completed',
  conclusion: 'failure',
  run_started_at: '2026-01-01T00:00:00Z',
};
const item = {
  id: 1,
  name: 'visual-baselines',
  workflow_run: run,
  digest: `sha256:${'0'.repeat(64)}`,
  created_at: run.run_started_at,
  expired: false,
  expires_at: '2099-01-01T00:00:00Z',
};
test('reject stale run, attempt, provenance and expired or duplicate artifacts', () => {
  verifyRun(run, 2, 1, sha);
  for (const change of [
    { run_attempt: 2 },
    { head_sha: 'b'.repeat(40) },
    { path: 'another.yml' },
    { head_repository: { full_name: 'fork' } },
  ])
    expect(() => verifyRun({ ...run, ...change }, 2, 1, sha)).toThrow();
  expect(artifactFor([item], item.name, run)).toEqual(item);
  for (const artifacts of [[item, item], [], [{ ...item, expires_at: '2021-01-01T00:00:00Z' }]])
    expect(() => artifactFor(artifacts, item.name, run)).toThrow();
});
const png = PNG.sync.write(new PNG({ width: 2, height: 2, fill: true }));
const hash = createHash('sha256').update(png).digest('hex');
test('Playground verifies both sides of a CI difference and never substitutes a local image', async () => {
  const baselineBlob = createHash('sha1').update(`blob ${png.length}\0`).update(png).digest('hex');
  const row = { name: 'a.png', outcome: 'difference', baselineBlob, candidateDigest: hash };
  const input = {
    run,
    artifacts: [{ ...item, name: 'visual-diff-review' }],
    index: { rows: [row] },
  };
  const entries = new Map(['expected', 'actual', 'diff'].map((kind) => [`a-${kind}.png`, png]));
  const read = async () => (name) => entries.get(name);
  const encoded = png.toString('base64');
  await expect(reviewImages(input, row.name, read)).resolves.toEqual({
    candidate: encoded,
    baseline: encoded,
    diff: encoded,
  });
  await expect(reviewImages(input, '../a.png', read)).rejects.toThrow();
  entries.set('a-expected.png', Buffer.concat([png, png]));
  await expect(reviewImages(input, row.name, read)).rejects.toThrow();
  entries.set('a-expected.png', png);
  entries.set('a-actual.png', Buffer.concat([png, png]));
  await expect(reviewImages(input, row.name, read)).rejects.toThrow();
});
const fixture = gitFixture(({ write, git }) => {
  write('images/a.png', 'original');
  write('images/b.png', 'untouched');
  git('add', 'images');
  git('commit', '-qm', 'seed');
});

const remoteFixture = gitFixture(({ cwd, write, git }) => {
  write('.gitignore', 'node_modules/\n');
  write('e2e/visual/__screenshots__/a.png', 'original');
  write('e2e/visual/__screenshots__/b.png', 'untouched');
  write('e2e/visual/stages.spec.ts', 'fixture');
  write(
    'node_modules/@playwright/test/cli.js',
    `process.stdout.write(JSON.stringify([{id:'test',project:'visual-390',file:'e2e/visual/stages.spec.ts',owner:'avalon'}]))`,
  );
  for (const name of ['a.png', 'b.png'])
    chmodSync(join(cwd, 'e2e/visual/__screenshots__', name), 0o644);
  git('add', '.');
  git('commit', '-qm', 'synthetic checkout');
});

test.for(['Target', 'Auto'])('imports %s after main advances', (mode, t) => {
  const { root, cwd, env, write, git } = remoteFixture(t);
  const head = git('rev-parse', 'HEAD');
  const actualRun = { ...run, head_sha: head };
  const names = ['a.png', 'b.png', 'new.png'];
  const plan = {
    checkout: head,
    mode,
    target: mode === 'Target' ? 'stages' : '',
    base: mode === 'Auto' ? sha : null,
    reason: null,
    scope: 'targeted',
    specs: ['e2e/visual/stages.spec.ts'],
    owners: [],
    tests: [
      { id: 'test', project: 'visual-390', file: 'e2e/visual/stages.spec.ts', owner: 'avalon' },
    ],
  };
  const source = {
    run: 2,
    head,
    base: head,
    checkout: head,
    inputDigest: digest(plan),
    environmentDigest: environmentDigestForFixture(),
  };
  function environmentDigestForFixture() {
    const script = resolve('scripts/lib/visualPlan.mjs');
    return execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import {environmentDigest} from ${JSON.stringify(script)};process.stdout.write(environmentDigest('HEAD'))`,
      ],
      { cwd, env, encoding: 'utf8' },
    );
  }
  const part = {
    source,
    shard: 'visual-390-1',
    attempt: 1,
    producer: 1,
    tests: [{ id: 'test', status: 'passed', names }],
    files: names.map((name) => ({ name, candidateDigest: hash })),
  };
  const data = { source, producer: 1, parts: [part], plan };
  const comparison = names.map((name) => ({
    name,
    outcome: name === 'new.png' ? 'new' : 'difference',
    region: 'Other changes',
  }));
  function archive(id, name, entries) {
    for (const [member, content] of Object.entries(entries)) write(`../${member}`, content);
    execFileSync('zip', ['-q', `${id}.zip`, ...Object.keys(entries)], { cwd: root, env });
    const digest = `sha256:${createHash('sha256')
      .update(readFileSync(join(root, `${id}.zip`)))
      .digest('hex')}`;
    return { ...item, workflow_run: actualRun, id, name, digest };
  }
  const candidates = archive(
    1,
    'visual-preview-candidates',
    Object.fromEntries(names.map((name) => [name, png])),
  );
  const originals = new Map(
    names
      .slice(0, 2)
      .map((name) => [name, git('rev-parse', `HEAD:e2e/visual/__screenshots__/${name}`)]),
  );
  const { json, markdown } = report(
    data,
    comparison,
    1,
    run.run_started_at,
    { digest: candidates.digest.slice(7), expiresAt: item.expires_at },
    originals,
  );
  const index = JSON.parse(json);
  verifyReview(actualRun, index, { data, comparison }, candidates);
  for (const change of [{ id: 3 }, { run_attempt: 2 }, { head_sha: sha }])
    expect(() =>
      verifyReview({ ...actualRun, ...change }, index, { data, comparison }, candidates),
    ).toThrow();
  expect(() => verifyReview(actualRun, index, { data, comparison }, item)).toThrow();
  const review = archive(2, 'visual-review-index-1', {
    'visual-index.json': json,
    'summary.md': markdown,
    'review.html': 'mock',
    'proof.json': JSON.stringify({ data, comparison }),
  });
  write('../run.json', JSON.stringify(actualRun));
  write(
    '../comparison.json',
    JSON.stringify({
      base_commit: { sha },
      merge_base_commit: { sha },
      status: 'ahead',
      ahead_by: 1,
      behind_by: 0,
      total_commits: 1,
      commits: [{ sha: head }],
      files: [{ status: 'modified', filename: 'e2e/visual/stages.spec.ts' }],
    }),
  );
  write('../artifacts.json', JSON.stringify({ total_count: 2, artifacts: [candidates, review] }));
  write(
    '../gh',
    `#!/bin/sh
case "$2" in
 */compare/${sha}...${head}) echo pinned >> ../queries; cat ../comparison.json ;;
 */compare/main...*) echo '{"base_commit":{"sha":"${'b'.repeat(40)}"}}' ;;
 */runs/2) cat ../run.json ;;
 */runs/2/artifacts\\?per_page=100) cat ../artifacts.json ;;
 */artifacts/1/zip) cat ../1.zip ;;
 */artifacts/2/zip) cat ../2.zip ;;
 *) exit 3 ;;
esac
`,
  );
  const args = [
    resolve('scripts/visual-accept.mjs'),
    '--run',
    '2',
    '--attempt',
    '1',
    '--reviewed',
    '--change',
    'a.png',
    '--add',
    'new.png',
  ];
  execFileSync(process.execPath, args, { cwd, env });
  if (mode === 'Auto') expect(readFileSync(join(root, 'queries'), 'utf8')).toBe('pinned\n');
  expect(git('status', '--porcelain')).toEqual(
    'M e2e/visual/__screenshots__/a.png\n?? e2e/visual/__screenshots__/new.png',
  );
  expect(readFileSync(join(cwd, 'e2e/visual/__screenshots__/a.png'))).toEqual(png);
});
test('replay a partial report; replace one approved difference and one separate addition only', (t) => {
  const { cwd, git } = fixture(t);
  const baselines = new Map(
    ['a.png', 'b.png', 'other.png'].map((name) => [
      name,
      name === 'other.png' ? sha : git('rev-parse', `HEAD:images/${name}`),
    ]),
  );
  const names = ['a.png', 'b.png', 'new.png'];
  const source = {
    run: 2,
    head: sha,
    base: sha,
    checkout: sha,
    inputDigest: hash,
    environmentDigest: hash,
  };
  const plan = {
    scope: 'targeted',
    tests: [
      { id: 'id', owner: 'avalon', file: 'e2e/visual/stages.spec.ts', project: 'visual-390' },
    ],
  };
  const part = {
    source,
    shard: 'visual-390-1',
    attempt: 1,
    producer: 1,
    tests: [{ id: 'id', status: 'passed', names }],
    files: names.map((name) => ({ name, candidateDigest: hash })),
  };
  const data = { source, producer: 1, parts: [part], plan };
  const compare = names.map((name) => ({
    name,
    outcome: name === 'new.png' ? 'new' : 'difference',
    region: 'Top band only',
  }));
  const build = (value) =>
    report(
      value,
      compare,
      1,
      run.run_started_at,
      { digest: hash, expiresAt: item.expires_at },
      baselines,
    );
  const index = JSON.parse(build(data).json);
  expect(index.coverage.excluded).toEqual(['other.png']);
  expect(() => build({ ...data, plan: { ...plan, scope: 'full' } })).toThrow();
  expect(renderCIReview(index, () => png)).toContain('查看差异图');
  const archive = { names, read: () => png };
  for (const approvals of [[], ['new.png'], ['a.png', 'a.png'], ['../a.png']])
    expect(() => validateApproval(index, archive, approvals, [])).toThrow();
  expect(() =>
    validateApproval(index, { ...archive, names: names.slice(1) }, ['a.png'], []),
  ).toThrow();
  expect(() =>
    validateApproval(index, { ...archive, read: () => Buffer.from('bad') }, ['a.png'], []),
  ).toThrow();
  const writes = validateApproval(index, archive, ['a.png'], ['new.png']);
  const root = realpathSync(join(cwd, 'images'));
  applyApproved(root, writes, baselines);
  expect(readFileSync(join(root, 'b.png'), 'utf8')).toBe('untouched');
  expect(readFileSync(join(root, 'a.png'))).toEqual(png);
  expect(readFileSync(join(root, 'new.png'))).toEqual(png);
});
