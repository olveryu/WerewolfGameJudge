import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { LedgerBlocked } from '../.agents/skills/deliver-change/scripts/ledger-table.mjs';
import { checkAudit } from '../.agents/skills/engineering-audit/scripts/audit-ledger.mjs';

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
const finding = (id, status = 'resolved', proof = 'src/room.ts:12') =>
  `| ${id} | assessment | repeated effect | one receipt | ${status} | ${proof} |`;
const change = (name, { status = 'done', items = [finding('T0')] } = {}) => [
  `| C-${name} | ${status} | report | ${status === 'done' ? '#1' : ''} |`,
  items.join('\n'),
  `| C-${name} | high | update | https://ci.example/1 | ${sha} | ${sha} | ${sha} | revert | clear |`,
];
const d1Done = '| D1 | Commands | done | d1.md | retrospective |';
const twoDirections = '| D1 | Commands | done | d1.md | |\n| D2 | Timers | active | d2.md | due |';
const bothDone =
  '| D1 | Commands | done | d1.md | |\n| D2 | Timers | done | d2.md | retrospective |';
const threeDirections = `${bothDone.replace('retrospective', '')}\n| D3 | Queues | active | d3.md | due |`;
const transferred = (to = 'D2') => finding('T1', 'transferred', to);
const moved = '| T1 | D1 | D2 | moved | open |';

function checker(t, { directions = d1Done, carryovers = '', ledgers } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, rows] of Object.entries(ledgers ?? { 'd1.md': change('D1') })) {
    writeFileSync(join(dir, name), fill(changeTemplate, [...rows]));
  }
  mkdirSync(join(dir, 'folder'));
  const audit = join(dir, 'audit.md');
  writeFileSync(audit, fill(auditTemplate, [directions, carryovers]));
  // Runs the checker in process and returns `OK` or the blocking message.
  const run = (mode, code) => {
    try {
      checkAudit(audit, { mode, code });
      return 'OK';
    } catch (error) {
      if (error instanceof LedgerBlocked) return `BLOCKED: ${error.message}`;
      throw error;
    }
  };
  run.cli = (...args) =>
    spawnSync(process.execPath, [script, audit, ...args], { encoding: 'utf8' });
  return run;
}

test('advances only after the direction is delivered', (t) => {
  const run = checker(t);
  expect(run()).toBe('OK');
  expect(run('--advance', 'D1')).toBe('OK');
  expect(run('--advance', 'D9')).toContain('D9: not delivered');
  const active = checker(t, { directions: '| D1 | Commands | active | | due |' });
  expect(active()).toBe('OK');
  expect(active('--advance', 'D1')).toContain('not delivered');
  const ok = run.cli('--advance', 'D1');
  expect([ok.status, ok.stdout]).toEqual([0, '--advance OK: 1 directions, 0 carryovers\n']);
  for (const args of [['--advance'], ['--advance', 'D1', 'extra'], ['--close']]) {
    const usage = run.cli(...args);
    expect([usage.status, usage.stderr]).toEqual([
      1,
      'BLOCKED: Usage: node check-audit.mjs AUDIT [--advance CODE]\n',
    ]);
  }
});

test('validates the direction table', (t) => {
  expect(checker(t, { directions: '' })()).toContain('No directions');
  expect(checker(t, { directions: d1Done.replace('done', 'started') })()).toContain(
    'D1: invalid direction or status',
  );
  expect(checker(t, { directions: d1Done.replace('Commands', '-') })()).toContain(
    'D1: invalid direction or status',
  );
});

test('requires a closed change ledger owned by one direction', (t) => {
  const open = { 'd1.md': change('D1', { status: 'active' }) };
  expect(checker(t, { ledgers: open })()).toContain('D1: change ledger');
  expect(checker(t, { directions: '| D1 | Commands | done | | retrospective |' })()).toContain(
    'missing change ledger',
  );
  const shared = bothDone.replace('d2.md', 'd1.md');
  expect(checker(t, { directions: shared })()).toMatch(/D2: change ledger .* belongs to D1/);
  for (const [path, code] of [
    ['d9.md', 'ENOENT'],
    ['folder', 'EISDIR'],
  ]) {
    const lost = checker(t, { directions: d1Done.replace('d1.md', path) }).cli();
    expect(lost.status).toBe(1);
    expect(lost.stderr.trim()).toMatch(
      new RegExp(`^BLOCKED: D1: change ledger .*${path}: Cannot read ledger .*: ${code}$`),
    );
  }
});

test('blocks premature advancement and missing retrospectives', (t) => {
  expect(checker(t, { directions: d1Done.replace('retrospective', 'due') })()).toContain(
    'retrospective',
  );
  expect(checker(t, { directions: d1Done.replace('retrospective', '') })()).toContain(
    'final retrospective',
  );
  const directions = `| D0 | First | active | | |\n${d1Done}`;
  expect(checker(t, { directions })()).toContain('previous direction unfinished');
});

test('validates carryover rows', (t) => {
  const ledgers = { 'd1.md': change('D1', { items: [transferred()] }) };
  const run = (carryovers) => checker(t, { directions: twoDirections, carryovers, ledgers })();
  expect(run(moved)).toBe('OK');
  expect(run('| T1 | D1 | D9 | moved | open |')).toContain('T1: unknown direction');
  expect(run('| T1 | D9 | D2 | moved | open |')).toContain('T1: unknown direction');
  expect(run('| T1 | D1 | D1 | moved | open |')).toContain(
    'T1: carryover must move to a later direction',
  );
  expect(run('| T1 | D2 | D1 | moved | open |')).toContain(
    'T1: carryover must move to a later direction',
  );
  expect(run('| T1 | D1 | D2 | TBD | open |')).toContain('T1: missing reason');
  expect(run('| T1 | D1 | D2 | moved | closed |')).toContain('invalid carryover status');
});

test('accepts a carryover recorded while its source direction is still active', (t) => {
  const directions = '| D1 | Commands | active | d1.md | |\n| D2 | Timers | pending | | due |';
  const ledgers = { 'd1.md': change('D1', { status: 'active', items: [transferred()] }) };
  expect(checker(t, { directions, carryovers: moved, ledgers })()).toBe('OK');
});

test('ties every transferred finding to its owner record', (t) => {
  const run = (ledgers, carryovers = moved, directions = twoDirections) =>
    checker(t, { directions, carryovers, ledgers })();
  const source = { 'd1.md': change('D1', { items: [transferred()] }) };
  expect(run(source, '')).toContain('T1: D1 transfers it without a carryover');
  expect(run({ 'd1.md': change('D1') })).toContain('T1: D1 does not mark it transferred');
  expect(run({ 'd1.md': change('D1', { items: [transferred('D9')] }) })).toContain(
    'T1: transfer proof must name D2',
  );
  const later = {
    'd1.md': change('D1', { items: [transferred('D3')] }),
    'd2.md': change('D2', { items: [transferred('D3')] }),
  };
  expect(run(later, '| T1 | D1 | D3 | moved | open |', threeDirections)).toContain(
    'T1: D2 holds it outside carryover D1 to D3',
  );
});

test('moves an item again by updating the owner record, not intermediate directions', (t) => {
  const run = (ledgers, carryovers) =>
    checker(t, { directions: threeDirections, carryovers, ledgers })();
  const again = '| T1 | D1 | D3 | moved, then moved again | open |';
  const source = { 'd1.md': change('D1', { items: [transferred('D3')] }), 'd2.md': change('D2') };
  expect(run(source, again)).toBe('OK');
  const stalePointer = { ...source, 'd1.md': change('D1', { items: [transferred('D2')] }) };
  expect(run(stalePointer, again)).toContain('T1: transfer proof must name D3');
  const closedMidway = { ...source, 'd2.md': change('D2', { items: [finding('T1')] }) };
  expect(run(closedMidway, again)).toContain('T1: D2 holds it outside carryover D1 to D3');
});

test('resolves a carryover only after the destination closes it', (t) => {
  const d1 = change('D1', { items: [transferred()] });
  const fixed = { 'd1.md': d1, 'd2.md': change('D2', { items: [finding('T1')] }) };
  expect(checker(t, { directions: bothDone, carryovers: moved, ledgers: fixed })()).toContain(
    'T1: unfinished in D2',
  );
  const resolved = moved.replace('open', 'resolved');
  expect(checker(t, { directions: bothDone, carryovers: resolved, ledgers: fixed })()).toBe('OK');
  const kept = {
    'd1.md': d1,
    'd2.md': change('D2', { items: [finding('T1', 'retained', 'idempotent by design')] }),
  };
  expect(checker(t, { directions: bothDone, carryovers: resolved, ledgers: kept })()).toBe('OK');
  const forgotten = { 'd1.md': d1, 'd2.md': change('D2') };
  expect(
    checker(t, { directions: bothDone, carryovers: resolved, ledgers: forgotten })(),
  ).toContain('T1: resolved before D2 closed it');
  const inProgress = {
    'd1.md': d1,
    'd2.md': change('D2', { status: 'active', items: [finding('T1', 'open', '')] }),
  };
  expect(
    checker(t, { directions: twoDirections, carryovers: resolved, ledgers: inProgress })(),
  ).toContain('T1: resolved before D2 closed it');
  const noLedger = twoDirections.replace('d2.md', '');
  expect(
    checker(t, { directions: noLedger, carryovers: resolved, ledgers: { 'd1.md': d1 } })(),
  ).toContain('T1: resolved before D2 closed it');
});
