import { test, expect } from 'vitest';
import { matrixFor, verifyParts } from './visual-ci.mjs';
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
