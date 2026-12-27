import assert from 'node:assert/strict';
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from './lib/preflight.mjs';
import { digest, fileDigest } from './lib/visualSnapshot.mjs';
import { verifyParts } from './visual-ci.mjs';
import { renderVisualIndex } from './visual-index.mjs';
import { renderCIReview } from './visual-review.mjs';

export const baselineRoot = 'e2e/visual/__screenshots__';
export function baselineMap() {
  return new Map(
    files('ls-tree', '-z', 'HEAD:' + baselineRoot).map((entry) => {
      const [meta, name] = entry.split('\t');
      assert.match(meta, /^100644 blob [a-f0-9]{40}$/);
      assert.match(name, /^[\w-]+\.png$/);
      return [name, meta.split(' ')[2]];
    }),
  );
}

/** Rebuild the same index during import, without relying on an artifact's self-described scope. */
export function report(data, comparison, attempt, observedAt, artifact, baselines = baselineMap()) {
  const { source, parts, plan, producer } = data;
  const tests = verifyParts(data, parts, attempt);
  const excluded = [...baselines.keys()].filter((name) => !tests.has(name));
  if (plan.scope === 'full') assert.deepEqual(excluded, []);
  const shards = [],
    receipts = [];
  const images = {};
  const metadata = new Map();
  for (const part of parts) {
    if (!part.files.length) continue;
    const origin = { shard: part.shard, attempt: part.attempt, sourceDigest: digest(part) };
    const planned = [],
      actual = [];
    for (const { name, candidateDigest } of part.files) {
      const { id, project, file, owner } = tests.get(name);
      images[name] = { id, project, file, owner };
      const baselineBlob = baselines.get(name) ?? null;
      planned.push({ name, baselineBlob, state: null });
      actual.push({ name, candidateDigest, state: null });
      metadata.set(name, { candidateDigest, baselineBlob });
    }
    shards.push({ ...origin, files: planned });
    receipts.push({ ...origin, source, files: actual });
  }
  const results = comparison?.map(({ name, outcome, region }) => {
    assert(tests.has(name));
    images[name].region = region;
    return { name, outcome, ...metadata.get(name) };
  });
  const status = results
    ? { status: 'complete', source, attempt, results }
    : { status: 'failed', source, attempt };
  return renderVisualIndex(
    {
      version: 1,
      purpose: 'regression',
      source,
      attempt,
      shards,
      receipts,
      comparison: status,
      observedAt,
      candidates: { source, attempt, ...artifact },
      differences: null,
    },
    {
      scope: plan.scope,
      mode: plan.mode,
      target: plan.target,
      from: plan.from,
      impactBase: plan.base,
      fallback: plan.fallback,
      producer,
      excluded,
      images,
    },
  );
}

if (import.meta.main) {
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const data = read('visual-render.json');
  const paths = globSync('test-results-visual/*/comparison.json');
  assert(paths.length <= 1);
  const comparison = paths.length ? read(paths[0]) : null;
  const now = Date.now();
  const timestamp = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const artifact = {
    digest: process.env.CANDIDATE_DIGEST.replace(/^sha256:/, ''),
    expiresAt: timestamp(now + 7 * 86400000),
  };
  const { json, markdown } = report(
    data,
    comparison,
    Number(process.env.GITHUB_RUN_ATTEMPT),
    timestamp(now),
    artifact,
  );
  const index = JSON.parse(json);
  mkdirSync('visual-report');
  writeFileSync('visual-report/visual-index.json', json);
  writeFileSync('visual-report/summary.md', markdown);
  writeFileSync('visual-report/proof.json', JSON.stringify({ data, comparison }));
  if (comparison) {
    const html = renderCIReview(index, (name, kind) => {
      const file =
        kind === 'baseline'
          ? join(baselineRoot, name)
          : kind === 'candidate'
            ? join('baselines', name)
            : join(paths[0], '..', name.replace(/\.png$/, '-diff.png'));
      if (kind === 'candidate')
        assert.equal(fileDigest(file), index.rows.find((row) => row.name === name).candidateDigest);
      return readFileSync(file);
    });
    writeFileSync('visual-report/review.html', html);
  } else throw new Error('Comparison did not finish; no reviewable candidates');
}
