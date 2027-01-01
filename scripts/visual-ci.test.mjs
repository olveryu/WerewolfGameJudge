import { test, expect } from 'vitest';
import { matrixFor, verifyParts } from './visual-ci.mjs';
import { localIndex } from './visual-local.mjs';
import { reviewDelta } from './visual-delta.mjs';
const project = 'visual-390';
const plan = {
  scope: 'targeted',
  tests: [
    { id: 'a', project },
    { id: 'b', project },
  ],
};
const data = { source: { run: 1 }, producer: 1, plan };
const part = {
  source: data.source,
  producer: 1,
  shard: `${project}-1`,
  attempt: 1,
  tests: [
    { id: 'a', status: 'passed', names: ['a.png', 'b.png'] },
    { id: 'b', status: 'passed', names: [] },
  ],
  files: [{ name: 'a.png' }, { name: 'b.png' }],
};
test('review reuse requires a real checkpoint, viewer, environment and identical pixels', () => {
  const state = {
    provider: 'room-fixture',
    group: 'avalon',
    scene: 'vote',
    recipe: 'room',
    recipeVersion: 1,
    actor: 'host',
    seat: 0,
    targetSeat: null,
    checkpoint: 'a',
    project,
    width: 390,
    height: 844,
    textPercent: 100,
  };
  const tests = [{ ...part.tests[0], states: [state] }, part.tests[1]];
  const receipt = { ...part, tests };
  const dynamic = { ...tests[0], intent: [state] };
  const verifyIntent = (entry) =>
    verifyParts(data, [{ ...part, tests: [entry, part.tests[1]] }], 1);
  expect(verifyIntent(dynamic).get('a.png').plannedState).toEqual(state);
  expect(() => verifyIntent({ ...dynamic, states: [{ ...state, recipe: 'other' }] })).toThrow();
  expect(() => verifyIntent({ ...dynamic, states: [{ ...state, actor: 'player' }] })).toThrow();
  const plannedTests = [{ ...plan.tests[0], planned: [state] }, plan.tests[1]];
  const capturePlan = { ...data, plan: { ...plan, tests: plannedTests } };
  expect(verifyParts(capturePlan, [receipt], 1).get('a.png').state).toEqual(state);
  const build = (executions) =>
    localIndex(
      { environmentDigest: 'a'.repeat(64) },
      plannedTests,
      executions,
      part.files.map(({ name }) => ({ name, outcome: 'difference', region: 'Other changes' })),
      new Map(part.files.map(({ name }) => [name, 'b'.repeat(64)])),
      new Map(part.files.map(({ name }) => [name, 'c'.repeat(40)])),
    );
  const index = build(tests);
  expect(reviewDelta(index, index)).toEqual({ unchangedEvidence: ['a.png'], review: ['b.png'] });
  for (const change of [
    (i) => (i.source.environmentDigest = 'f'.repeat(64)),
    (i) => (i.rows[0].state.actor = 'player'),
    (i) => (i.rows[0].candidateDigest = 'e'.repeat(64)),
    (i) => (i.rows[0].baselineBlob = 'd'.repeat(40)),
    (i) => (i.coverage.images['a.png'].id = 'other'),
  ]) {
    const next = structuredClone(index);
    change(next);
    expect(reviewDelta(index, next).review).toEqual(['a.png', 'b.png']);
  }
  expect(() => build(tests.slice(0, 1))).toThrow('Missing tests');
  for (const states of [
    [],
    [{ ...state, actor: 'spectator', seat: null }],
    [{ ...state, recipe: 'other' }],
    [state, state],
    [{ ...state, project: 'other' }],
    [{ ...state, checkpoint: 'wrong' }],
  ]) {
    const invalid = [{ ...tests[0], states }, tests[1]];
    expect(() => build(invalid)).toThrow();
    expect(() => verifyParts(capturePlan, [{ ...receipt, tests: invalid }], 1)).toThrow();
  }
});
test('only populated preview projects; full cannot silently drop a project', () => {
  expect(matrixFor(plan).include).toEqual([{ project, index: 1, total: 1 }]);
  expect(matrixFor({ scope: 'skip', tests: [] }).include).toEqual([]);
  expect(() => matrixFor({ ...plan, scope: 'full' })).toThrow();
});
test('receipt verifies geometry, multi-image assertions, producer and partition', () => {
  expect(verifyParts(data, [part], 1).size).toBe(2);
  for (const parts of [
    [part, part],
    [{ ...part, tests: part.tests.slice(0, 1) }],
    [{ ...part, files: part.files.slice(1) }],
    [{ ...part, source: { run: 2 } }],
    [{ ...part, attempt: 2 }],
  ])
    expect(() => verifyParts(data, parts, 1)).toThrow();
});

test('requires canonical screenshot inputs even if the receipt and file agree', () => {
  const verify = (name, file = name) =>
    verifyParts(
      data,
      [
        {
          ...part,
          tests: [{ id: 'a', status: 'passed', names: [name] }, part.tests[1]],
          files: [{ name: file }],
        },
      ],
      1,
    );
  const actual = 'webkit-iphone-avalon-vote-dialog-844x390.png';
  expect(verify(actual).has(actual)).toBe(true);
  for (const name of [
    'webkit-iphone-avalon-vote-dialog__844x390.png',
    'admin_rooms.png',
    'room--700x900.png',
  ]) {
    expect(() => verify(name)).toThrow(/Non-canonical screenshot name/);
    expect(() => verify(name, actual)).toThrow(/Non-canonical screenshot name/);
  }
  expect(() => verify(actual, 'other-844x390.png')).toThrow();
});
