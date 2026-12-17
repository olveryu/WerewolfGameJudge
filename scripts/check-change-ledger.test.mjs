import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { checkChangeLedger } from '../.agents/skills/deliver-change/scripts/change-ledger.mjs';
import { LedgerBlocked } from '../.agents/skills/deliver-change/scripts/ledger-table.mjs';

const skill = new URL('../.agents/skills/deliver-change/', import.meta.url);
const script = fileURLToPath(new URL('scripts/check-ledger.mjs', skill));
const template = readFileSync(new URL('references/change-ledger-template.md', skill), 'utf8');
const sha = 'a'.repeat(40);
const stale = 'b'.repeat(40);
const item = '| T1 | assessment | repeated effect | one receipt | resolved | src/room.ts:12 |';
const done = '| C1 | done | report | https://github.com/o/r/pull/1 |';
const noChange = '| C1 | done | report | no-change: design retained, see history |';

function reviewRow(fields = {}) {
  const row = {
    name: 'C1',
    risk: 'high',
    update: 'update',
    validation: 'https://ci.example/run/1',
    ci: sha,
    self: sha,
    independent: sha,
    rollback: 'revert',
    hold: 'clear',
    ...fields,
  };
  return `| ${Object.values(row).join(' | ')} |`;
}

// Runs the checker in process and returns `OK` or the blocking message.
function write(t, text) {
  const dir = mkdtempSync(join(tmpdir(), 'change-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const ledger = join(dir, 'ledger.md');
  writeFileSync(ledger, text);
  return (mode, head) => {
    try {
      checkChangeLedger(ledger, { mode, head });
      return 'OK';
    } catch (error) {
      if (error instanceof LedgerBlocked) return `BLOCKED: ${error.message}`;
      throw error;
    }
  };
}

const cli = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

function checker(t, { change, items = item, review = reviewRow() } = {}) {
  const rows = [change ?? '| C1 | active | initial report | |', items, review];
  return write(
    t,
    template.replace(/^\|[-| :]+\|$/gm, (line) => {
      const row = rows.shift();
      return row ? `${line}\n${row}` : line;
    }),
  );
}

test('distinguishes a valid record from release and final delivery', (t) => {
  const run = checker(t);
  expect(run()).toBe('OK');
  expect(run('--before-merge', sha)).toBe('OK');
  expect(run('--close')).toContain('not delivered');
  const held = checker(t, { review: reviewRow({ hold: 'held' }) });
  expect(held()).toBe('OK');
  expect(held('--before-merge', sha)).toContain('missing release');
  expect(checker(t, { change: done })('--before-merge', sha)).toContain('require active change');
  expect(checker(t, { change: done })('--close')).toBe('OK');
});

test('rejects malformed invocations and reports results through the exit code', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'change-cli-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const ledger = join(dir, 'ledger.md');
  writeFileSync(
    ledger,
    template.replace(/^\|[-| :]+\|$/m, (line) => `${line}\n| C1 | active | report | |`),
  );
  const ok = cli(ledger);
  expect([ok.status, ok.stdout.trim()]).toEqual([0, 'Structure OK: C1, 0 items']);
  const blocked = cli(ledger, '--before-merge', sha);
  expect([blocked.status, blocked.stderr]).toEqual([
    1,
    'BLOCKED: C1: require active change and review record\n',
  ]);
  for (const args of [
    ['--before-merge', 'abc1234'],
    ['--before-merge'],
    ['--close', sha],
    ['--merge'],
    ['--close', '', 'extra'],
  ]) {
    expect(cli(ledger, ...args).stderr).toContain('Usage');
  }
  expect(cli().stderr).toContain('Usage');
});

test('requires CI, self-review and independent review of the same revision at every risk', (t) => {
  for (const risk of ['high', 'standard']) {
    for (const [field, column] of [
      ['independent', 'Independent head'],
      ['self', 'Self head'],
    ]) {
      const review = reviewRow({ risk, [field]: stale });
      expect(checker(t, { review })('--before-merge', sha)).toContain(`stale ${column}`);
      expect(checker(t, { change: done, review })()).toContain(`stale ${column}`);
    }
  }
  expect(checker(t)('--before-merge', stale)).toContain('stale CI head');
  const short = reviewRow({ ci: 'abc1234', self: 'abc1234', independent: 'abc1234' });
  expect(checker(t, { change: done, review: short })()).toContain('missing release or CI');
});

test('requires assessment, its update, validation evidence and rollback before release', (t) => {
  expect(checker(t, { change: '| C1 | active | - | |' })('--before-merge', sha)).toContain(
    'missing assessment',
  );
  const retained = item.replace('resolved | src/room.ts:12', 'retained | idempotent by design');
  const unassessed = noChange.replace('report', '-');
  expect(checker(t, { change: unassessed, items: retained, review: '' })()).toContain(
    'missing assessment',
  );
  const cases = [
    [{ update: 'TBD' }, 'missing assessment update'],
    [{ rollback: '-' }, 'missing rollback'],
    [{ validation: 'tests pass' }, 'validation needs a link'],
  ];
  for (const [fields, message] of cases) {
    const review = reviewRow(fields);
    expect(checker(t, { review })('--before-merge', sha)).toContain(message);
    expect(checker(t, { change: done, review })()).toContain(message);
  }
});

test('accepts exactly one valid review row naming the change', (t) => {
  const two = `${reviewRow()}\n${reviewRow({ name: 'C2' })}`;
  expect(checker(t, { review: two })()).toContain('at most one review row');
  expect(checker(t, { review: reviewRow({ name: 'C2' }) })()).toContain(
    'Review must name change C1',
  );
  expect(checker(t, { review: reviewRow({ risk: 'medium' }) })()).toContain(
    'invalid review risk or hold',
  );
  expect(checker(t, { review: reviewRow({ hold: 'ok' }) })()).toContain(
    'invalid review risk or hold',
  );
});

test('checks statuses, duplicate IDs, required fields and closure evidence', (t) => {
  expect(checker(t, { change: '| C1 | shipped | report | |' })()).toContain('C1: invalid status');
  expect(checker(t, { items: `${item}\n${item}` })()).toContain('duplicate ID');
  expect(checker(t, { items: item.replace('resolved', 'closed') })()).toContain(
    'invalid finding status',
  );
  for (const field of ['assessment', 'repeated effect', 'one receipt']) {
    for (const placeholder of ['TBD', '-', 'pending', '待填']) {
      expect(checker(t, { items: item.replace(field, placeholder) })()).toContain(
        'origin, reason and acceptance',
      );
    }
  }
  expect(checker(t, { items: item.replace('src/room.ts:12', '') })()).toContain('closure evidence');
  for (const evidence of ['regression test', '无', 'none']) {
    expect(checker(t, { items: item.replace('src/room.ts:12', evidence) })()).toContain(
      'resolved proof needs a link',
    );
  }
  for (const evidence of ['https://x.example/a', 'fixed in 1a2b3c4', 'PR #12']) {
    expect(checker(t, { items: item.replace('src/room.ts:12', evidence) })()).toBe('OK');
  }
  const retained = item.replace('resolved | src/room.ts:12', 'retained | idempotent by design');
  expect(checker(t, { items: retained })()).toBe('OK');
  const run = checker(t, { items: item.replace('resolved', 'blocked') });
  expect(run('--before-merge', sha)).toContain('open items T1');
});

test('closes only a delivered change with verifiable delivery', (t) => {
  expect(checker(t, { change: done, items: item.replace('resolved', 'open') })()).toContain(
    'unfinished',
  );
  expect(checker(t, { change: '| C1 | done | report | merged |' })()).toContain(
    'delivery needs a link',
  );
  const two = `${done}\n| C2 | active | report | |`;
  expect(checker(t, { change: two })()).toContain('Expected one change');
});

test('separates a no-change decision from an unreviewed change', (t) => {
  expect(checker(t, { change: done, review: '' })('--close')).toContain(
    'C1: delivered change needs a review record',
  );
  const retained = item.replace('resolved | src/room.ts:12', 'retained | idempotent by design');
  expect(checker(t, { change: noChange, items: retained, review: '' })('--close')).toBe('OK');
  expect(checker(t, { change: noChange, items: retained })()).toContain(
    'C1: a no-change decision has no review record',
  );
  expect(checker(t, { change: noChange, review: '' })()).toContain(
    'T1: a no-change delivery cannot resolve a finding',
  );
  const noReason = noChange.replace('design retained, see history', 'TBD');
  expect(checker(t, { change: noReason, items: retained, review: '' })()).toContain(
    'C1: no-change needs a reason',
  );
});

test('never closes a transferred finding on its own, whatever it names', (t) => {
  const transferred = item.replace('resolved | src/room.ts:12', 'transferred | D2');
  const run = checker(t, { change: done, items: transferred });
  expect(run()).toBe('OK');
  for (const proof of ['D2', 'Standalone', 'none', 'D7']) {
    const items = transferred.replace('D2', proof);
    expect(checker(t, { change: done, items })('--close')).toContain(
      'T1: transferred findings close only through the engineering-audit checker',
    );
  }
  expect(checker(t, { items: transferred.replace('D2', '-') })()).toContain('closure evidence');
  const audited = template.replace(
    '| Change | Status | Assessment | Delivery |\n| ------ | ------ | ---------- | -------- |',
    '| Change | Audit | Status | Assessment | Delivery |\n| --- | --- | --- | --- | --- |\n| C1 | standalone | done | report | #1 |',
  );
  expect(write(t, audited)()).toContain('Expected one table: Change,Status');
});

test('rejects malformed tables', (t) => {
  const table = template.replace(/^\|[-| :]+\|$/m, (line) => `${line}\n${done}`);
  const run = (text) => write(t, text)();
  expect(run(`${table}\n| Change | Status | Assessment | Delivery |\n| - | - | - | - |`)).toContain(
    'Expected one table',
  );
  expect(run(table.replace(/^\| -+ \| -+ \| -+ \| -+ \|$/m, '| x | x | x | x |'))).toContain(
    'Invalid table separator',
  );
  expect(run(table.replace(done, `${done}\n\n| C2 | done | report | #2 |`))).toContain(
    'Unexpected table break',
  );
  expect(run(table.replace(/^\| -+ \| -+ \| -+ \| -+ \|$/m, '| - | - | - |'))).toContain(
    'Invalid table separator',
  );
  expect(run(table.replace(done, '| C1 | done | report |'))).toContain('Malformed row');
  expect(run(table.replace(done, done.slice(1)))).toContain('Malformed row');
});

test('reports an unreadable ledger in one line', (t) => {
  const missingFile = join(tmpdir(), 'no-such-ledger.md');
  const dir = mkdtempSync(join(tmpdir(), 'change-dir-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  for (const [path, code] of [
    [missingFile, 'ENOENT'],
    [dir, 'EISDIR'],
  ]) {
    const result = cli(path);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(`BLOCKED: Cannot read ledger ${path}: ${code}`);
  }
});
