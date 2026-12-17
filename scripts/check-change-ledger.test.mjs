import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const skill = new URL('../.agents/skills/deliver-change/', import.meta.url);
const script = fileURLToPath(new URL('scripts/check-ledger.mjs', skill));
const template = readFileSync(new URL('references/change-ledger-template.md', skill), 'utf8');
const sha = 'a'.repeat(40);
const stale = 'b'.repeat(40);
const item = '| T1 | assessment | repeated effect | one receipt | resolved | regression test |';
const done = '| C1 | standalone | done | report | merged |';

function reviewRow({
  name = 'C1',
  risk = 'high',
  independent = sha,
  rollback = 'revert',
  hold = 'clear',
} = {}) {
  return `| ${name} | ${risk} | update | tests | ${sha} | ${sha} | ${independent} | ${rollback} | ${hold} |`;
}

function checker(t, { change, items = item, review = reviewRow() } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'change-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const rows = [change ?? '| C1 | standalone | active | initial report | |', items, review];
  const ledger = join(dir, 'ledger.md');
  writeFileSync(
    ledger,
    template.replace(/^\|[-| :]+\|$/gm, (line) => {
      const row = rows.shift();
      return row ? `${line}\n${row}` : line;
    }),
  );
  return (...args) => spawnSync(process.execPath, [script, ledger, ...args], { encoding: 'utf8' });
}

test('distinguishes a valid record from release and final delivery', (t) => {
  const run = checker(t);
  expect(run().status).toBe(0);
  expect(run('--before-merge', sha).status).toBe(0);
  expect(run('--close').stderr).toContain('not delivered');
  const held = checker(t, { review: reviewRow({ hold: 'held' }) });
  expect(held().status).toBe(0);
  expect(held('--before-merge', sha).stderr).toContain('missing release');
  expect(checker(t, { change: done })('--before-merge', sha).stderr).toContain(
    'require active change',
  );
});

test('requires independent review of the actual revision at every risk level', (t) => {
  expect(
    checker(t, { review: reviewRow({ independent: stale }) })('--before-merge', sha).stderr,
  ).toContain('stale Independent head');
  const standard = checker(t, { review: reviewRow({ risk: 'standard', independent: stale }) });
  expect(standard('--before-merge', sha).stderr).toContain('stale Independent head');
  expect(checker(t)('--before-merge', stale).stderr).toContain('stale CI head');
  expect(
    checker(t, { review: reviewRow({ rollback: 'N/A' }) })('--before-merge', sha).stderr,
  ).toContain('rollback');
});

test('accepts exactly one review row naming the change', (t) => {
  const two = `${reviewRow()}\n${reviewRow({ name: 'C2' })}`;
  expect(checker(t, { review: two })().stderr).toContain('at most one review row');
  expect(checker(t, { review: reviewRow({ name: 'C2' }) })().stderr).toContain(
    'Review must name change C1',
  );
});

test('checks duplicate IDs, required fields, proof and unresolved work', (t) => {
  expect(checker(t, { items: `${item}\n${item}` })().stderr).toContain('duplicate ID');
  for (const placeholder of ['TBD', 'N/A', '待定']) {
    expect(checker(t, { items: item.replace('assessment', placeholder) })().stderr).toContain(
      'origin, reason and acceptance',
    );
  }
  expect(checker(t, { items: item.replace('regression test', '') })().stderr).toContain(
    'closure evidence',
  );
  const run = checker(t, { items: item.replace('resolved', 'blocked') });
  expect(run('--before-merge', sha).stderr).toContain('open items T1');
});

test('closes only a delivered change with a matching review', (t) => {
  expect(checker(t, { change: done })('--close').status).toBe(0);
  const staleReview = reviewRow({ independent: stale });
  expect(checker(t, { change: done, review: staleReview })().stderr).toContain(
    'stale Independent head',
  );
  expect(checker(t, { change: done, items: item.replace('resolved', 'open') })().stderr).toContain(
    'unfinished',
  );
  expect(checker(t, { change: '| C1 | standalone | done | report | |' })().stderr).toContain(
    'missing assessment or delivery',
  );
  const two = `${done}\n| C2 | standalone | active | report | |`;
  expect(checker(t, { change: two })().stderr).toContain('Expected one change');
});

test('separates a no-change decision from an unreviewed change', (t) => {
  expect(checker(t, { change: done, review: '' })('--close').stderr).toContain(
    'C1: delivered change needs a review record',
  );
  const noChange = '| C1 | standalone | done | report | no-change: design retained, see history |';
  expect(checker(t, { change: noChange, review: '' })('--close').status).toBe(0);
  expect(checker(t, { change: noChange })().stderr).toContain(
    'C1: a no-change decision has no review record',
  );
  const noReason = noChange.replace('design retained, see history', 'TBD');
  expect(checker(t, { change: noReason, review: '' })().stderr).toContain(
    'C1: no-change needs a reason',
  );
});

test('allows transfers only inside an audit direction', (t) => {
  const transferred = item.replace('resolved | regression test', 'transferred | D2');
  expect(checker(t, { change: done, items: transferred })().stderr).toContain(
    'T1: transferred outside an audit direction',
  );
  const direction = '| C1 | D1 | done | report | merged |';
  expect(checker(t, { change: direction, items: transferred })('--close').status).toBe(0);
  expect(
    checker(t, { change: direction, items: transferred.replace('D2', '-') })().stderr,
  ).toContain('closure evidence');
  expect(checker(t, { change: '| C1 | | active | report | |' })().stderr).toContain(
    'C1: missing audit',
  );
});

test('reports a missing ledger in one line', () => {
  const result = spawnSync(process.execPath, [script, join(tmpdir(), 'no-such-ledger.md')], {
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toMatch(/^BLOCKED: Ledger not found: .*no-such-ledger\.md$/);
});
