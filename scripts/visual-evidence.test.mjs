import { expect, test } from 'vitest';

import { readEvidencePair } from './visual-evidence.mjs';

const state = {
  provider: 'playground',
  group: 'secrethitler',
  scene: 'viewing',
  recipe: 'first-view',
  recipeVersion: 1,
  checkpoint: 'seen-1-of-8',
  actor: 'guest',
  seat: 1,
  targetSeat: null,
  project: 'chromium',
  width: 390,
  height: 844,
  textPercent: 100,
};
const original = {
  kind: 'offline',
  revision: 'a'.repeat(40),
  inputDigest: 'b'.repeat(64),
  environmentDigest: 'c'.repeat(64),
};
const changed = { ...original, revision: 'd'.repeat(40), inputDigest: 'e'.repeat(64) };

function pair(purpose, left, right, overrides = {}) {
  return readEvidencePair({
    version: 1,
    purpose,
    left: { state, source: left },
    right: { state: { ...state, ...overrides }, source: right },
  });
}

test('keeps historical mockups and regression references out of actual comparisons', () => {
  const historical = { kind: 'historical', reference: 'original' };
  const mock = { kind: 'mock', reference: 'proposal' };
  const baseline = { kind: 'baseline', reference: 'expected' };
  const candidate = { kind: 'candidate', reference: 'actual' };
  expect(pair('proposal', historical, mock).left.source).toEqual(historical);
  expect(pair('regression', baseline, candidate).right.source).toEqual(candidate);
  expect(() => pair('revision', historical, mock)).toThrow(/captures/);
  expect(() => pair('revision', baseline, candidate)).toThrow(/captures/);
  expect(() => pair('proposal', baseline, mock)).toThrow(/original/);
  expect(() => pair('regression', original, candidate)).toThrow(/baseline/);
  expect(() => pair('revision', original, { kind: 'offline' })).toThrow();
  expect(() => pair('proposal', historical, { ...mock, approved: true })).toThrow();
});

test('compares the same state across revisions, including different frozen inputs at one HEAD', () => {
  const dirty = { ...original, inputDigest: changed.inputDigest };
  for (const source of [changed, dirty]) {
    const result = pair('revision', original, source);
    expect(result.left.state).toEqual(result.right.state);
  }
  for (const mismatch of [
    { seat: 0 },
    { actor: 'host' },
    { targetSeat: 3 },
    { checkpoint: 'seen-8-of-8' },
    { textPercent: 200 },
    { recipeVersion: 2 },
  ])
    expect(() => pair('revision', original, changed, mismatch)).toThrow(/business keys/);
  expect(() => pair('revision', original, { ...changed, kind: 'live' })).toThrow(/captures/);
  expect(() =>
    pair('revision', original, { ...changed, environmentDigest: 'f'.repeat(64) }),
  ).toThrow(/environments/);
  expect(() => pair('revision', original, original)).toThrow(/inputs/);
});

test('progression changes only the checkpoint within one frozen capture source', () => {
  const next = { checkpoint: 'seen-8-of-8' };
  expect(pair('progression', original, original, next).right.state.checkpoint).toBe(
    next.checkpoint,
  );
  expect(() => pair('progression', original, changed, next)).toThrow(/inputs/);
  expect(() => pair('progression', original, original)).toThrow(/business keys/);
});
