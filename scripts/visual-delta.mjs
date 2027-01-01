import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { evidenceState } from './visual-evidence.mjs';

/** Identify reusable evidence, not approvals. Unmapped images always require human review. */
export function reviewDelta(previous, current) {
  for (const index of [previous, current]) {
    assert.equal(index.comparison, 'complete');
    assert.deepEqual(index.missing, []);
    assert.match(index.source.environmentDigest, /^[a-f0-9]{64}$/);
    assert.equal(new Set(index.rows.map((row) => row.name)).size, index.rows.length);
  }
  const old = new Map(previous.rows.map((row) => [row.name, row]));
  const delta = { unchangedEvidence: [], review: [] };
  for (const row of current.rows) {
    if (row.outcome === 'match') continue;
    const prior = old.get(row.name);
    const unchanged =
      row.state &&
      prior &&
      current.coverage.images[row.name].id &&
      previous.source.environmentDigest === current.source.environmentDigest &&
      previous.coverage.images[row.name].id === current.coverage.images[row.name].id &&
      isDeepStrictEqual(evidenceState.parse(row.state), prior.state) &&
      row.baselineBlob === prior.baselineBlob &&
      row.candidateDigest === prior.candidateDigest &&
      row.outcome === prior.outcome;
    delta[unchanged ? 'unchangedEvidence' : 'review'].push(row.name);
  }
  return delta;
}

if (import.meta.main) {
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  console.log(JSON.stringify(reviewDelta(read(process.argv[2]), read(process.argv[3])), null, 2));
}
