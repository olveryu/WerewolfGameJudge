import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  lstatSync,
  mkdtempSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { git, requireClean } from './lib/preflight.mjs';
import { environmentDigest, planVisual, repository, visualWorkflow } from './lib/visualPlan.mjs';
import { digest, fileDigest } from './lib/visualSnapshot.mjs';
import { baselineRoot, baselineMap, report } from './visual-report.mjs';

const gh = (path, options = {}) =>
  execFileSync('gh', ['api', `repos/${repository}/actions/${path}`], options);
const api = (path) => JSON.parse(gh(path));

/** A manual preview must belong to this checkout, not a PR merge ref or another attempt. */
export function verifyRun(run, id, attempt, sha) {
  assert.equal(run.id, id);
  assert.equal(run.run_attempt, attempt);
  assert.equal(run.head_sha, sha);
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.head_repository.full_name, repository);
  assert.equal(run.path, visualWorkflow);
  assert.equal(run.event, 'workflow_dispatch');
  assert.equal(run.status, 'completed');
  assert(['failure', 'success'].includes(run.conclusion));
}
export function artifactFor(artifacts, name, run) {
  const matches = artifacts.filter((item) => item.name === name);
  assert.equal(matches.length, 1, `Missing or duplicate artifact ${name}`);
  const [item] = matches;
  assert.equal(item.workflow_run.id, run.id);
  assert.equal(item.workflow_run.head_sha, run.head_sha);
  assert.equal(item.expired, false);
  assert(
    Date.parse(item.expires_at) > Date.now() &&
      Date.parse(item.created_at) >= Date.parse(run.run_started_at),
  );
  assert.match(item.digest, /^sha256:[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(item.id) && item.id > 0);
  return item;
}

/** Never extract untrusted paths. Read only exact flat member names, after verifying the archive. */
function download(dir, item) {
  const path = join(dir, `${item.id}.zip`);
  const fd = openSync(path, 'wx');
  try {
    gh(`artifacts/${item.id}/zip`, { stdio: ['ignore', fd, 'inherit'] });
  } finally {
    closeSync(fd);
  }
  assert.equal(`sha256:${fileDigest(path)}`, item.digest);
  const names = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' })
    .replace(/\n$/, '')
    .split('\n');
  for (const name of names) assert.match(name, /^\w[\w-]*\.(png|json|md|html)$/);
  assert.equal(new Set(names).size, names.length);
  return {
    names,
    read(name) {
      assert(names.includes(name));
      return execFileSync('unzip', ['-p', path, name], { maxBuffer: 80 * 1024 * 1024 });
    },
  };
}

/** Validate the entire candidate set before allowing any individual replacement. */
export function validateApproval(index, archive, changes, additions) {
  assert.equal(index.comparison, 'complete');
  assert.equal(index.missing.length, 0);
  assert.deepEqual([...archive.names].sort(), index.rows.map((row) => row.name).sort());
  const selected = new Set([...changes, ...additions]);
  assert(
    selected.size > 0 && selected.size === changes.length + additions.length,
    'Explicit, unique approvals required',
  );
  const writes = new Map();
  for (const row of index.rows) {
    assert.match(row.name, /^[\w-]+\.png$/);
    const bytes = archive.read(row.name);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), row.candidateDigest);
    assert(bytes.length >= 24 && bytes.readUInt32BE(16) * bytes.readUInt32BE(20) <= 16777216);
    PNG.sync.read(bytes);
    if (!selected.has(row.name)) continue;
    assert.equal(row.outcome, additions.includes(row.name) ? 'new' : 'difference');
    writes.set(row.name, bytes);
  }
  assert.equal(writes.size, selected.size, 'Unknown approved image');
  return writes;
}

/** Stage replacements on the destination filesystem; roll back any already moved on failure. */
export function applyApproved(root, writes, baselines) {
  assert.equal(realpathSync(root), resolve(root));
  const dir = mkdtempSync(join(root, '.reviewed-'));
  const applied = [];
  try {
    for (const [name, bytes] of writes) {
      assert.match(name, /^[\w-]+\.png$/);
      const target = join(root, name);
      if (baselines.has(name)) {
        assert(lstatSync(target).isFile());
        assert.equal(git('hash-object', '--', target).trim(), baselines.get(name));
      } else assert.equal(lstatSync(target, { throwIfNoEntry: false }), undefined);
      writeFileSync(join(dir, name), bytes, { flag: 'wx' });
    }
    for (const name of writes.keys()) {
      const target = join(root, name);
      if (baselines.has(name)) renameSync(target, join(dir, `old-${name}.backup`));
      applied.push(name);
      renameSync(join(dir, name), target);
    }
  } catch (error) {
    for (const name of applied.reverse()) {
      const target = join(root, name);
      if (baselines.has(name)) renameSync(join(dir, `old-${name}.backup`), target);
      else rmSync(target, { force: true });
    }
    rmSync(dir, { recursive: true });
    throw error;
  }
  rmSync(dir, { recursive: true });
}

async function accept(dir) {
  const { values } = parseArgs({
    options: {
      run: { type: 'string' },
      attempt: { type: 'string' },
      reviewed: { type: 'boolean' },
      change: { type: 'string', multiple: true, default: [] },
      add: { type: 'string', multiple: true, default: [] },
    },
  });
  const id = Number(values.run),
    attempt = Number(values.attempt);
  assert(
    values.reviewed &&
      values.change.length + values.add.length > 0 &&
      Number.isSafeInteger(id) &&
      id > 0 &&
      Number.isSafeInteger(attempt) &&
      attempt > 0,
    'Use --run ID --attempt N --reviewed --change NAME.png or --add NAME.png',
  );
  const sha = git('rev-parse', 'HEAD').trim();
  requireClean(sha);
  const run = api(`runs/${id}`);
  verifyRun(run, id, attempt, sha);
  const { artifacts, total_count: count } = api(`runs/${id}/artifacts?per_page=100`);
  assert.equal(count, artifacts.length);
  const bundle = download(dir, artifactFor(artifacts, `visual-review-index-${attempt}`, run));
  assert.deepEqual(bundle.names.sort(), [
    'proof.json',
    'review.html',
    'summary.md',
    'visual-index.json',
  ]);
  const index = JSON.parse(bundle.read('visual-index.json'));
  const { data, comparison } = JSON.parse(bundle.read('proof.json'));
  const { mode, target, from } = data.plan;
  const plan = await planVisual({ manual: true, update: false, mode, target, from });
  assert.deepEqual(plan, data.plan);
  assert.equal(data.producer, attempt);
  assert(data.parts.every((part) => part.attempt === attempt));
  assert.deepEqual(data.source, {
    run: id,
    head: sha,
    base: sha,
    checkout: sha,
    inputDigest: digest(plan),
    environmentDigest: environmentDigest(sha),
  });
  const item = artifactFor(
    artifacts,
    plan.scope === 'full' ? 'visual-baselines' : 'visual-preview-candidates',
    run,
  );
  assert(Date.parse(index.candidates.expiresAt) > Date.now());
  const baselines = baselineMap();
  const rebuilt = report(
    data,
    comparison,
    attempt,
    index.observedAt,
    { digest: item.digest.slice(7), expiresAt: index.candidates.expiresAt },
    baselines,
  );
  assert.deepEqual(index, JSON.parse(rebuilt.json));
  const writes = validateApproval(index, download(dir, item), values.change, values.add);
  verifyRun(api(`runs/${id}`), id, attempt, sha);
  requireClean(sha);
  applyApproved(baselineRoot, writes, baselines);
  process.stdout.write(
    `Applied ${writes.size} approved images; review git diff before committing.\n`,
  );
}
if (import.meta.main) {
  const dir = mkdtempSync(join(tmpdir(), 'visual-accept-'));
  try {
    await accept(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}
