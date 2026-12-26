import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const skill = new URL('../.agents/skills/engineering-audit/', import.meta.url);
const script = fileURLToPath(new URL('scripts/check-ledger.mjs', skill));
const template = readFileSync(new URL('references/audit-ledger-template.md', skill), 'utf8');
const sha = 'a'.repeat(40);
const item = '| T1 | D1 | repeated effect | D1 | one receipt | resolved | regression test |';

function checker(
  t,
  { direction, items = item, independent = sha, hold = 'clear', review = true } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const rows = [
    direction ?? '| D1 | Commands | active | initial report | | due |',
    items,
    review
      ? `| D1 | high | update | tests | ${sha} | ${sha} | ${independent} | revert | ${hold} |`
      : '',
  ];
  const ledger = join(dir, 'ledger.md');
  writeFileSync(
    ledger,
    template.replace(/^\|[-| :]+\|$/gm, (line) => `${line}\n${rows.shift()}`),
  );
  return (...args) => spawnSync(process.execPath, [script, ledger, ...args], { encoding: 'utf8' });
}

const assessment = {
  direction: '| D1 | Commands | assessed | verdict | report | retrospective |',
  items:
    '| T1 | D1 | repeated effect | D1 | one receipt | blocked | owner: platform; evidence: report §1 |',
  review: false,
};

test('read-only completion lists unresolved work and permits sequencing, not delivery or merge', (t) => {
  const run = checker(t, {
    ...assessment,
    direction: `${assessment.direction}\n| D2 | Next | active | | | due |`,
  });
  const result = run('--close-assessment', 'D1');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('T1 (blocked, owner: platform; evidence: report §1)');
  expect(run('--close', 'D1').status).toBe(1);
  expect(run('--before-merge', 'D1', sha).status).toBe(1);
  expect(checker(t)('--close-assessment', 'D1').status).toBe(1);
});

test('assessment cannot hide missing evidence, implementation, or an outstanding checkpoint', (t) => {
  for (const change of [
    { review: true, hold: 'held' },
    { items: item },
    { items: assessment.items.replace('platform', 'TBD') },
    { items: assessment.items.replace('report §1', '') },
    { direction: assessment.direction.replace('retrospective', 'due') },
    { direction: assessment.direction.replace('assessed', 'done') },
  ]) {
    expect(checker(t, { ...assessment, ...change })().status).toBe(1);
  }
});

test('distinguishes a valid record from release and final delivery', (t) => {
  const run = checker(t);
  expect(run('--before-merge', 'D1', sha).status).toBe(0);
  expect(run('--close', 'D1').stderr).toContain('not delivered');
  const held = checker(t, { hold: 'held' });
  expect(held().status).toBe(0);
  expect(held('--before-merge', 'D1', sha).stderr).toContain('missing release');
});

test('requires independent review of the actual high-risk revision', (t) => {
  const run = checker(t, { independent: 'b'.repeat(40) });
  expect(run('--before-merge', 'D1', sha).stderr).toContain('stale Independent head');
});

test('checks duplicate IDs, ownership, proof and unresolved work', (t) => {
  expect(checker(t, { items: `${item}\n${item}` })().stderr).toContain('duplicate ID');
  expect(checker(t, { items: item.replace('effect | D1', 'effect | D2') })().stderr).toContain(
    'owner',
  );
  expect(checker(t, { items: item.replace('regression test', '') })().stderr).toContain(
    'closure evidence',
  );
  const run = checker(t, { items: item.replace('resolved', 'blocked') });
  expect(run('--before-merge', 'D1', sha).stderr).toContain('open items T1');
});

test('blocks premature advancement and missing retrospectives', (t) => {
  const done = '| D1 | Commands | done | report | merged | retrospective |';
  expect(checker(t, { direction: done })('--close', 'D1').status).toBe(0);
  expect(checker(t, { direction: done.replace('retrospective', 'due') })().stderr).toContain(
    'retrospective',
  );
  const direction = `| D0 | First | active | report | | |\n${done}`;
  expect(checker(t, { direction })().stderr).toContain('previous direction unfinished');
});
