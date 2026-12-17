import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const skills = new URL('../.agents/skills/', import.meta.url);
const script = fileURLToPath(new URL('engineering-audit/scripts/check-audit.mjs', skills));
const auditTemplate = readFileSync(
  new URL('engineering-audit/references/audit-ledger-template.md', skills),
  'utf8',
);
const changeTemplate = readFileSync(
  new URL('deliver-change/references/change-ledger-template.md', skills),
  'utf8',
);
const sha = 'a'.repeat(40);
const fill = (template, rows) =>
  template.replace(/^\|[-| :]+\|$/gm, (line) => (rows.length ? `${line}\n${rows.shift()}` : line));
const delivered = [
  '| C1 | done | report | merged |',
  '| T1 | assessment | repeated effect | one receipt | resolved | regression test |',
  `| C1 | high | update | tests | ${sha} | ${sha} | ${sha} | revert | clear |`,
];
const undelivered = ['| C1 | active | report | |', delivered[1], delivered[2]];

function checker(t, { directions, carryovers = '', change = delivered } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'd1-change.md'), fill(changeTemplate, [...change]));
  const rows = [directions ?? '| D1 | Commands | done | d1-change.md | retrospective |'];
  if (carryovers) rows.push(carryovers);
  const audit = join(dir, 'audit.md');
  writeFileSync(audit, fill(auditTemplate, rows));
  return (...args) => spawnSync(process.execPath, [script, audit, ...args], { encoding: 'utf8' });
}

test('advances only after the direction is delivered', (t) => {
  const run = checker(t);
  expect(run().status).toBe(0);
  expect(run('--advance', 'D1').status).toBe(0);
  const active = checker(t, { directions: '| D1 | Commands | active | | due |' });
  expect(active().status).toBe(0);
  expect(active('--advance', 'D1').stderr).toContain('not delivered');
});

test('requires a closed change ledger for every delivered direction', (t) => {
  expect(checker(t, { change: undelivered })().stderr).toContain('D1: change ledger');
  expect(
    checker(t, { directions: '| D1 | Commands | done | | retrospective |' })().stderr,
  ).toContain('missing change ledger');
});

test('blocks premature advancement and missing retrospectives', (t) => {
  const done = '| D1 | Commands | done | d1-change.md | retrospective |';
  expect(checker(t, { directions: done.replace('retrospective', 'due') })().stderr).toContain(
    'retrospective',
  );
  expect(checker(t, { directions: done.replace('retrospective', '') })().stderr).toContain(
    'final retrospective',
  );
  const directions = `| D0 | First | active | | |\n${done}`;
  expect(checker(t, { directions })().stderr).toContain('previous direction unfinished');
});

test('tracks carryovers between known directions', (t) => {
  const directions = '| D1 | Commands | done | d1-change.md | |\n| D2 | Timers | active | | due |';
  expect(checker(t, { directions, carryovers: '| T1 | D1 | D2 | moved | open |' })().status).toBe(
    0,
  );
  expect(
    checker(t, { directions, carryovers: '| T1 | D1 | D9 | moved | open |' })().stderr,
  ).toContain('T1: check from, to and reason');
  const closed = directions.replace('active | | due', 'done | d1-change.md | retrospective');
  expect(
    checker(t, { directions: closed, carryovers: '| T1 | D1 | D2 | moved | open |' })().stderr,
  ).toContain('T1: unfinished in D2');
});
