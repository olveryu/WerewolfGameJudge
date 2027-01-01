import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { runPlaywrightInImage } from './lib/playwrightImage.mjs';
import { git } from './lib/preflight.mjs';
import { discoverTests, environmentDigest } from './lib/visualPlan.mjs';
import { digest, fileDigest } from './lib/visualSnapshot.mjs';
import { applyApproved, validateApproval } from './visual-accept.mjs';
import { assertScreenshotName, checkedStates } from './visual-ci.mjs';
import { baselineMap, baselineRoot } from './visual-report.mjs';
import { renderCIReview } from './visual-review.mjs';

const read = (name) => JSON.parse(readFileSync(name, 'utf8'));

function source() {
  assert.equal(git('diff', '--name-only'), '', 'Stage the exact design inputs before capture');
  assert.equal(git('ls-files', '--others', '--exclude-standard'), '', 'Untracked inputs');
  assert.equal(
    git('diff', '--cached', '--name-only', '--', baselineRoot),
    '',
    'Baselines already staged',
  );
  const tree = git('write-tree').trim();
  return {
    tree,
    revision: git('rev-parse', 'HEAD').trim(),
    environmentDigest: environmentDigest(tree),
  };
}

/** Bind every output to an observed assertion and require even geometry-only tests to pass. */
export function localIndex(input, plan, executions, results, files, baselines) {
  const pending = new Map(plan.map((test) => [test.id, test]));
  assert(pending.size && pending.size === plan.length);
  const coverage = { images: {}, scope: 'full', excluded: [] };
  const checkpoints = new Map();
  for (const { id, status, names, states, intent } of executions) {
    const test = pending.get(id);
    assert(test && pending.delete(id), `Unexpected execution: ${id}`);
    assert.equal(status, 'passed');
    const observed = checkedStates(states, names, test, intent);
    for (const name of names) {
      assertScreenshotName(name);
      assert(!checkpoints.has(name), `Duplicate screenshot: ${name}`);
      checkpoints.set(name, observed.get(name) ?? null);
      coverage.images[name] = test;
    }
  }
  assert.equal(pending.size, 0, 'Missing tests');
  assert.deepEqual([...checkpoints.keys()].sort(), [...files.keys()].sort());
  assert.deepEqual(results.map((r) => r.name).sort(), [...files.keys()].sort());
  for (const name of baselines.keys()) assert(files.has(name), `Missing baseline: ${name}`);
  const counts = { new: 0, match: 0, difference: 0 };
  const rows = results.map(({ name, outcome, region }) => {
    assert(Object.hasOwn(counts, outcome) && (outcome === 'new') === !baselines.has(name));
    counts[outcome]++;
    coverage.images[name] = { ...coverage.images[name], region };
    return {
      name,
      outcome,
      state: checkpoints.get(name),
      baselineBlob: baselines.get(name) ?? null,
      candidateDigest: files.get(name),
    };
  });
  return { source: input, comparison: 'complete', missing: [], counts, rows, coverage };
}

function render(directory, images) {
  const platform = execFileSync('docker', ['info', '--format', '{{.OSType}}/{{.Architecture}}'], {
    encoding: 'utf8',
  }).trim();
  assert.match(
    platform,
    /^linux\/(amd64|x86_64)$/,
    `Renderer ${platform} differs from CI; use manual update`,
  );
  mkdirSync('test-results/visual-local', { recursive: true });
  mkdirSync(directory);
  process.env.E2E_ASSET_ORIGIN_PORT = '8082';
  process.env.VISUAL_RECEIPT = join(directory, 'execution.json');
  process.env.VISUAL_CANDIDATES = images;
  process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = 'false';
  execFileSync('pnpm', ['--filter', '@game-judge/web', 'run', 'build'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      WEB_ASSET_BASE: 'http://127.0.0.1:8082/',
      VITE_CF_API_URL: 'http://127.0.0.1:8787',
      VITE_SENTRY_DSN: '',
    },
  });
  for (const config of [
    'playwright.candidates.config.ts',
    'e2e/visual-comparison/candidate.config.ts',
  ]) {
    const status = runPlaywrightInImage({
      label: 'visual:prepare',
      playwrightArgs: [
        'test',
        '--config',
        config,
        '--forbid-only',
        '--output',
        join(directory, config.startsWith('e2e/') ? 'comparison' : 'render'),
      ],
      envNames: [
        'E2E_ASSET_ORIGIN_PORT',
        'VISUAL_RECEIPT',
        'VISUAL_CANDIDATES',
        'CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV',
      ],
    });
    assert.equal(status, 0, `Candidate generation failed: ${config}`);
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      reviewed: { type: 'string' },
      attempt: { type: 'string' },
      change: { type: 'string', multiple: true, default: [] },
      add: { type: 'string', multiple: true, default: [] },
    },
  });
  const input = source();
  const prepare = values.reviewed === undefined;
  const attempt = prepare ? `${input.tree}-${Date.now()}` : values.attempt;
  assert(attempt && /^[a-f0-9]{40}-\d+$/.test(attempt), 'Use --attempt from the preparation log');
  assert(attempt.startsWith(`${input.tree}-`), 'Candidate belongs to a different source tree');
  const directory = join('test-results/visual-local', attempt);
  const images = join(directory, 'images');
  if (prepare) {
    assert(
      !values.change.length && !values.add.length && !values.attempt,
      'Supply the reviewed digest',
    );
    console.log(`Candidate attempt ${attempt}`);
    render(directory, images);
  }
  const comparisons = globSync(`${directory}/comparison/*/comparison.json`);
  assert.equal(comparisons.length, 1);
  const names = readdirSync(images).sort();
  const candidates = new Map(
    names.map((name) => {
      assertScreenshotName(name);
      assert(lstatSync(join(images, name)).isFile());
      return [name, fileDigest(join(images, name))];
    }),
  );
  const baselines = baselineMap();
  const index = localIndex(
    input,
    discoverTests(),
    read(join(directory, 'execution.json')),
    read(comparisons[0]),
    candidates,
    baselines,
  );
  const key = digest(index);
  const candidate = (name) => readFileSync(join(images, name));
  assert.deepEqual(source(), input, 'Capture inputs changed');
  if (prepare) {
    const html = renderCIReview(index, (name, kind) => {
      if (kind === 'baseline') return readFileSync(join(baselineRoot, name));
      if (kind === 'candidate') return candidate(name);
      return readFileSync(join(comparisons[0], '..', name.replace(/\.png$/, '-diff.png')));
    });
    writeFileSync(join(directory, 'review.html'), html, { flag: 'wx' });
    writeFileSync(join(directory, 'visual-index.json'), JSON.stringify(index), { flag: 'wx' });
    console.log(
      `${directory}/review.html · ${JSON.stringify(index.counts)} · review digest ${key}`,
    );
    return;
  }
  assert.equal(values.reviewed, key, 'Stale approval');
  assert.deepEqual(read(join(directory, 'visual-index.json')), index);
  const writes = validateApproval(index, { names, read: candidate }, values.change, values.add);
  assert.deepEqual(source(), input);
  applyApproved(baselineRoot, writes, baselines);
  console.log(`Applied ${writes.size} reviewed candidates from ${key}`);
}

if (import.meta.main) main();
