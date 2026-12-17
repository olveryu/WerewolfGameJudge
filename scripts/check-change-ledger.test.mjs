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

function checker(
  t,
  { change, items = item, risk = 'high', independent = sha, hold = 'clear' } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'change-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const rows = [
    change ?? '| C1 | active | initial report | |',
    items,
    `| C1 | ${risk} | update | tests | ${sha} | ${sha} | ${independent} | revert | ${hold} |`,
  ];
  const ledger = join(dir, 'ledger.md');
  writeFileSync(
    ledger,
    template.replace(/^\|[-| :]+\|$/gm, (line) => `${line}\n${rows.shift()}`),
  );
  return (...args) => spawnSync(process.execPath, [script, ledger, ...args], { encoding: 'utf8' });
}

test('distinguishes a valid record from release and final delivery', (t) => {
  const run = checker(t);
  expect(run().status).toBe(0);
  expect(run('--before-merge', sha).status).toBe(0);
  expect(run('--close').stderr).toContain('not delivered');
  const held = checker(t, { hold: 'held' });
  expect(held().status).toBe(0);
  expect(held('--before-merge', sha).stderr).toContain('missing release');
});

test('requires independent review of the actual revision at every risk level', (t) => {
  expect(checker(t, { independent: stale })('--before-merge', sha).stderr).toContain(
    'stale Independent head',
  );
  const standard = checker(t, { risk: 'standard', independent: stale });
  expect(standard('--before-merge', sha).stderr).toContain('stale Independent head');
  expect(checker(t)('--before-merge', stale).stderr).toContain('stale CI head');
});

test('checks duplicate IDs, required fields, proof and unresolved work', (t) => {
  expect(checker(t, { items: `${item}\n${item}` })().stderr).toContain('duplicate ID');
  expect(checker(t, { items: item.replace('assessment', 'TBD') })().stderr).toContain(
    'origin, reason and acceptance',
  );
  expect(checker(t, { items: item.replace('regression test', '') })().stderr).toContain(
    'closure evidence',
  );
  expect(
    checker(t, { items: item.replace('resolved | regression test', 'transferred | -') })().stderr,
  ).toContain('closure evidence');
  const run = checker(t, { items: item.replace('resolved', 'blocked') });
  expect(run('--before-merge', sha).stderr).toContain('open items T1');
});

test('closes only a delivered change with a matching review', (t) => {
  const done = '| C1 | done | report | merged |';
  expect(checker(t, { change: done })('--close').status).toBe(0);
  const transferred = item.replace('resolved | regression test', 'transferred | D2');
  expect(checker(t, { change: done, items: transferred })('--close').status).toBe(0);
  expect(checker(t, { change: done, independent: stale })().stderr).toContain(
    'stale Independent head',
  );
  expect(checker(t, { change: done, items: item.replace('resolved', 'open') })().stderr).toContain(
    'unfinished',
  );
  expect(checker(t, { change: '| C1 | done | report | |' })().stderr).toContain(
    'missing assessment or delivery',
  );
  expect(checker(t, { change: `${done}\n| C2 | active | report | |` })().stderr).toContain(
    'Expected one change',
  );
});
