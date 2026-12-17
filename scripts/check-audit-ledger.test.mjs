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
  template.replace(/^\|[-| :]+\|$/gm, (line) => {
    const row = rows.shift();
    return row ? `${line}\n${row}` : line;
  });
const finding = (id, status = 'resolved', proof = 'regression test') =>
  `| ${id} | assessment | repeated effect | one receipt | ${status} | ${proof} |`;
const change = (audit, { status = 'done', items = [finding('T0')] } = {}) => [
  `| C-${audit} | ${audit} | ${status} | report | ${status === 'done' ? 'merged' : ''} |`,
  items.join('\n'),
  `| C-${audit} | high | update | tests | ${sha} | ${sha} | ${sha} | revert | clear |`,
];
const d1Done = '| D1 | Commands | done | d1.md | retrospective |';
const twoDirections = '| D1 | Commands | done | d1.md | |\n| D2 | Timers | active | d2.md | due |';
const bothDone =
  '| D1 | Commands | done | d1.md | |\n| D2 | Timers | done | d2.md | retrospective |';
const transferred = finding('T1', 'transferred', 'D2');

function checker(t, { directions = d1Done, carryovers = '', ledgers } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, rows] of Object.entries(ledgers ?? { 'd1.md': change('D1') })) {
    writeFileSync(join(dir, name), fill(changeTemplate, [...rows]));
  }
  const audit = join(dir, 'audit.md');
  writeFileSync(audit, fill(auditTemplate, [directions, carryovers]));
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

test('requires a closed change ledger of the same direction', (t) => {
  const open = { 'd1.md': change('D1', { status: 'active' }) };
  expect(checker(t, { ledgers: open })().stderr).toContain('D1: change ledger');
  expect(
    checker(t, { directions: '| D1 | Commands | done | | retrospective |' })().stderr,
  ).toContain('missing change ledger');
  const other = { 'd1.md': change('standalone') };
  expect(checker(t, { ledgers: other })().stderr).toContain(
    'D1: change ledger belongs to standalone',
  );
  const lost = checker(t, { directions: d1Done.replace('d1.md', 'd9.md') })();
  expect(lost.stderr.trim()).toMatch(/^BLOCKED: D1: change ledger .*d9\.md: Ledger not found: /);
  expect(lost.stderr.trim().split('\n')).toHaveLength(1);
});

test('blocks premature advancement and missing retrospectives', (t) => {
  expect(checker(t, { directions: d1Done.replace('retrospective', 'due') })().stderr).toContain(
    'retrospective',
  );
  expect(checker(t, { directions: d1Done.replace('retrospective', '') })().stderr).toContain(
    'final retrospective',
  );
  const directions = `| D0 | First | active | | |\n${d1Done}`;
  expect(checker(t, { directions })().stderr).toContain('previous direction unfinished');
});

test('validates carryover rows', (t) => {
  const ledgers = { 'd1.md': change('D1', { items: [transferred] }) };
  const run = (carryovers) => checker(t, { directions: twoDirections, carryovers, ledgers })();
  expect(run('| T1 | D1 | D2 | moved | open |').status).toBe(0);
  expect(run('| T1 | D1 | D9 | moved | open |').stderr).toContain('T1: unknown direction');
  expect(run('| T1 | D1 | D1 | moved | open |').stderr).toContain(
    'T1: carryover must move to a later direction',
  );
  expect(run('| T1 | D2 | D1 | moved | open |').stderr).toContain(
    'T1: carryover must move to a later direction',
  );
  expect(run('| T1 | D1 | D2 | 待定 | open |').stderr).toContain('T1: missing reason');
  expect(run('| T1 | D1 | D2 | moved | closed |').stderr).toContain('invalid carryover status');
});

test('ties every transferred finding to a carryover row', (t) => {
  const ledgers = { 'd1.md': change('D1', { items: [transferred] }) };
  expect(checker(t, { directions: twoDirections, ledgers })().stderr).toContain(
    'T1: D1 transfers it without a carryover',
  );
  const unmarked = { 'd1.md': change('D1') };
  expect(
    checker(t, {
      directions: twoDirections,
      carryovers: '| T1 | D1 | D2 | moved | open |',
      ledgers: unmarked,
    })().stderr,
  ).toContain('T1: D1 does not mark it transferred');
  const elsewhere = { 'd1.md': change('D1', { items: [finding('T1', 'transferred', 'D9')] }) };
  expect(
    checker(t, {
      directions: twoDirections,
      carryovers: '| T1 | D1 | D2 | moved | open |',
      ledgers: elsewhere,
    })().stderr,
  ).toContain('T1: transfer proof must name a later direction up to D2');
  const three = `${bothDone.replace('retrospective', '')}\n| D3 | Queues | active | | due |`;
  const early = {
    'd1.md': change('D1', { items: [transferred] }),
    'd2.md': change('D2', { items: [finding('T1', 'transferred', 'D3')] }),
  };
  expect(
    checker(t, {
      directions: three,
      carryovers: '| T1 | D2 | D3 | moved | open |',
      ledgers: early,
    })().stderr,
  ).toContain('T1: D1 is outside carryover D2 to D3');
  expect(
    checker(t, {
      directions: three,
      carryovers: '| T1 | D1 | D3 | moved twice | open |',
      ledgers: early,
    })().status,
  ).toBe(0);
});

test('resolves a carryover only after the destination closes it', (t) => {
  const moved = '| T1 | D1 | D2 | moved | open |';
  const d1 = change('D1', { items: [transferred] });
  const fixed = { 'd1.md': d1, 'd2.md': change('D2', { items: [finding('T1')] }) };
  expect(
    checker(t, { directions: bothDone, carryovers: moved, ledgers: fixed })().stderr,
  ).toContain('T1: unfinished in D2');
  const resolved = moved.replace('open', 'resolved');
  expect(checker(t, { directions: bothDone, carryovers: resolved, ledgers: fixed })().status).toBe(
    0,
  );
  const forgotten = { 'd1.md': d1, 'd2.md': change('D2') };
  expect(
    checker(t, { directions: bothDone, carryovers: resolved, ledgers: forgotten })().stderr,
  ).toContain('T1: resolved before D2 closed it');
  const noLedger = twoDirections.replace('d2.md', '');
  expect(
    checker(t, { directions: noLedger, carryovers: resolved, ledgers: { 'd1.md': d1 } })().stderr,
  ).toContain('T1: resolved before D2 closed it');
});
