import assert from 'node:assert/strict';
import {
  appendFileSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { git } from './lib/preflight.mjs';
import { planVisual, visualWorkflow, environmentDigest } from './lib/visualPlan.mjs';
import { digest, fileDigest } from './lib/visualSnapshot.mjs';
import { evidenceState } from './visual-evidence.mjs';

const env = process.env;
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, value) => writeFileSync(path, JSON.stringify(value), { flag: 'wx' });
const output = (key, value) => appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
const caps = { 'visual-390': 3, 'visual-webkit-iphone': 1, 'visual-viewports': 1 };
const screenshots = 'e2e/visual/__screenshots__';

/** Full gates retain all five shards. Small previews start only populated projects. */
export function matrixFor({ scope, tests }) {
  const include = [];
  for (const test of tests) assert(Object.hasOwn(caps, test.project));
  for (const [project, cap] of Object.entries(caps)) {
    const count = tests.filter((t) => t.project === project).length;
    const total = scope === 'full' ? cap : Math.min(cap, Math.ceil(count / 60));
    assert(count >= total, `Empty project: ${project}`);
    for (let index = 1; index <= total; index++) include.push({ project, index, total });
  }
  assert.equal(include.length === 0, scope === 'skip');
  return { include };
}

function build() {
  const manual =
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_WORKFLOW_REF?.startsWith(`${env.GITHUB_REPOSITORY}/${visualWorkflow}@`);
  if (env.UPDATE === 'true') assert(manual, 'Only a direct dispatch may prepare candidates');
  const plan = planVisual({
    manual,
    update: env.UPDATE === 'true',
    mode: env.MODE || 'Full',
    target: env.TARGET,
  });
  assert.equal(plan.checkout, env.GITHUB_SHA);
  const matrix = matrixFor(plan);
  output('matrix', JSON.stringify(matrix));
  output('scope', plan.scope);
  appendFileSync(
    env.GITHUB_STEP_SUMMARY,
    `Visual: ${plan.scope} · ${plan.tests.length} tests · ${matrix.include.length} shards · impact from ${plan.base ?? '—'} · expected ${plan.checkout}${plan.reason ? ` (${plan.reason}; expanded to Full)` : ''}\n`,
  );
  if (plan.scope === 'skip') return;
  const source = {
    run: Number(env.GITHUB_RUN_ID),
    head: env.PR_HEAD || plan.checkout,
    base: plan.checkout,
    checkout: plan.checkout,
    inputDigest: digest(plan),
    environmentDigest: environmentDigest(plan.checkout),
  };
  save('visual-plan.json', { plan, source, producer: Number(env.GITHUB_RUN_ATTEMPT) });
}

function load() {
  const data = read('visual-plan.json');
  assert.equal(data.source.checkout, git('rev-parse', 'HEAD').trim());
  assert.equal(data.source.run, Number(env.GITHUB_RUN_ID));
  assert.equal(data.source.inputDigest, digest(data.plan));
  assert.equal(data.source.environmentDigest, environmentDigest(data.source.checkout));
  assert(data.producer <= Number(env.GITHUB_RUN_ATTEMPT));
  return data;
}

const label = ({ project, index }) => `${project}-${index}`;
function slice(plan, part) {
  const tests = plan.tests.filter((t) => t.project === part.project);
  return plan.scope === 'full' ? tests : tests.filter((_, i) => i % part.total === part.index - 1);
}

/** Capture assertion inputs separately from PNG output, including multi-image and geometry-only tests. */
export default class VisualReceipt {
  tests = [];
  names = new Map();
  onStepBegin(test, _result, step) {
    if (step.category !== 'expect' || !step.title.includes('toHaveScreenshot(')) return;
    const list = this.names.get(test.id) ?? [];
    list.push(step.params?.expected);
    this.names.set(test.id, list);
  }
  onTestEnd(test, result) {
    const intent = result.annotations
      .filter(({ type }) => type === 'visual-intent')
      .map(({ description }) => evidenceState.parse(JSON.parse(description)));
    const states = result.annotations
      .filter(({ type }) => type === 'visual-checkpoint')
      .map(({ description }) => evidenceState.parse(JSON.parse(description)));
    this.tests.push({
      id: test.id,
      status: result.status,
      names: this.names.get(test.id) ?? [],
      states,
      intent,
    });
  }
  onEnd(result) {
    if (result.status === 'passed') save(env.VISUAL_RECEIPT ?? 'visual-execution.json', this.tests);
  }
}

function prepare() {
  const { plan } = load();
  const part = matrixFor(plan).include.find((p) => label(p) === env.E2E_BUNDLE_SHARD);
  assert(part);
  assert.equal(env.PROJECT, part.project);
  assert.equal(env.SHARD, `${part.index}/${part.total}`);
  if (plan.scope !== 'full')
    writeFileSync(
      'visual-selection.txt',
      slice(plan, part)
        .map((t) => t.selector)
        .join('\n'),
      { flag: 'wx' },
    );
}

export function assertScreenshotName(name) {
  assert.match(
    name,
    /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*\.png$/,
    `Non-canonical screenshot name: ${name}`,
  );
}

function receipt() {
  const { source, producer } = load();
  mkdirSync(screenshots, { recursive: true });
  const tests = read('visual-execution.json');
  for (const test of tests) test.names.forEach(assertScreenshotName);
  const files = readdirSync(screenshots).map((name) => ({
    name,
    candidateDigest: fileDigest(join(screenshots, name)),
  }));
  save(join(screenshots, 'receipt.json'), {
    source,
    producer,
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    shard: env.E2E_BUNDLE_SHARD,
    tests,
    files,
  });
}

/** Only explicitly observed checkpoints can participate in design evidence reuse. */
export function checkedStates(states = [], expected, { project, planned }, intent = []) {
  assert(!planned || !intent.length, 'Conflicting static and runtime capture plans');
  planned ??= intent;
  assert.deepEqual(
    states,
    planned,
    `Projection differs from capture plan for ${expected.join(', ')}`,
  );
  const checkpoints = new Map();
  for (const value of states) {
    const state = evidenceState.parse(value);
    const name = `${state.checkpoint}.png`;
    assert.equal(state.project, project);
    assert(expected.includes(name) && !checkpoints.has(name), `Invalid checkpoint: ${name}`);
    checkpoints.set(name, state);
  }
  return checkpoints;
}

/** Partition and file integrity are checked independently of the artifact directory listing. */
export function verifyParts({ source, producer, plan }, parts, attempt) {
  const matrix = matrixFor(plan).include;
  assert.deepEqual(parts.map((p) => p.shard).sort(), matrix.map(label).sort());
  const pending = new Set(plan.tests.map((t) => t.id));
  assert.equal(pending.size, plan.tests.length);
  const images = new Map();
  for (const part of matrix) {
    const item = parts.find((p) => p.shard === label(part));
    assert.deepEqual(item.source, source);
    assert.equal(item.producer, producer);
    assert(
      Number.isSafeInteger(item.attempt) && item.attempt >= producer && item.attempt <= attempt,
    );
    const allowed = new Map(slice(plan, part).map((t) => [t.id, t]));
    const names = [];
    for (const { id, status, names: expected, states, intent } of item.tests) {
      assert(allowed.has(id) && pending.delete(id), `Unexpected test: ${id}`);
      assert.equal(status, 'passed');
      const checkpoints = checkedStates(states, expected, allowed.get(id), intent);
      for (const name of expected) {
        assertScreenshotName(name);
        assert(!images.has(name), `Duplicate screenshot: ${name}`);
        images.set(name, {
          ...allowed.get(id),
          shard: item.shard,
          state: checkpoints.get(name) ?? null,
          plannedState:
            (allowed.get(id).planned ?? intent)?.find((s) => `${s.checkpoint}.png` === name) ??
            null,
        });
        names.push(name);
      }
    }
    assert.deepEqual(item.files.map((f) => f.name).sort(), names.sort());
  }
  assert.equal(pending.size, 0, 'Missing tests');
  return images;
}

function merge() {
  const data = load();
  const parts = readdirSync('parts').map((dir) => {
    const part = read(`parts/${dir}/receipt.json`);
    assert.equal(dir, `visual-part-${part.shard}`);
    return part;
  });
  const images = verifyParts(data, parts, Number(env.GITHUB_RUN_ATTEMPT));
  mkdirSync('baselines');
  for (const part of parts) {
    const dir = `parts/visual-part-${part.shard}`;
    assert.deepEqual(
      readdirSync(dir).sort(),
      ['receipt.json', ...part.files.map((f) => f.name)].sort(),
    );
    for (const file of part.files) {
      const path = join(dir, file.name);
      assert.equal(fileDigest(path), file.candidateDigest);
      linkSync(path, join('baselines', file.name));
    }
  }
  if (data.plan.scope === 'full') {
    for (const name of readdirSync(screenshots).filter((n) => n.endsWith('.png')))
      assert(images.has(name), `Missing regenerated baseline: ${name}`);
  } else save('visual-subset.json', [...images.keys()].sort());
  output('artifact', data.plan.scope === 'full' ? 'visual-baselines' : 'visual-preview-candidates');
  output('images', images.size);
  save('visual-render.json', { ...data, parts });
}

if (import.meta.main) {
  switch (process.argv[2]) {
    case 'build':
      build();
      break;
    case 'prepare':
      prepare();
      break;
    case 'receipt':
      receipt();
      break;
    case 'merge':
      merge();
      break;
    default:
      throw new Error('Unknown visual CI operation');
  }
}
