import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { test } from 'vitest';

import * as hints from '../packages/api-worker/src/games/drawguess/pinyinInitials.ts';
import { auditDrawGuessHints, parseAuditInput } from './drawguess-hint-audit.mjs';

const SCRIPT = fileURLToPath(new URL('./drawguess-hint-audit.mjs', import.meta.url));

test('flags polyphonic words, skips settled readings, and collects underivable words', () => {
  const report = auditDrawGuessHints(
    parseAuditInput([
      { word: '排行榜', storedInitials: 'p x b' },
      '银行',
      { word: '西瓜', storedInitials: 'x g' },
      '㐀㐁',
    ]),
    hints,
  );
  assert.equal(report.total, 4);
  assert.deepEqual(
    report.words.map(({ word, initials }) => [word, initials]),
    [
      ['排行榜', 'p h b'],
      ['银行', 'y h'],
      ['西瓜', 'x g'],
    ],
  );
  // 排行榜 is in the reading table, so polyphonic() (which ignores it) must not flag it again.
  assert.deepEqual(
    report.ambiguous.map(({ word, ambiguities }) => [word, ambiguities.map((a) => a.character)]),
    [['银行', ['行']]],
  );
  assert.deepEqual(report.mismatches, [
    { word: '排行榜', storedInitials: 'p x b', initials: 'p h b' },
  ]);
  assert.deepEqual(
    report.underivable.map(({ word, reason }) => [word, reason]),
    [['㐀㐁', 'invalidCharacter']],
  );
});

test('rejects input that is not a word list', () => {
  assert.throws(() => parseAuditInput({ words: [] }), /JSON array/);
  assert.throws(() => parseAuditInput([{ text: '西瓜' }]), /entry 0/);
});

test('exits non-zero when a word has no derivable hint, zero otherwise', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'drawguess-hint-audit-'));
  t.onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const run = async (words) => {
    const input = path.join(dir, `${words.length}.json`);
    await writeFile(input, JSON.stringify(words), 'utf8');
    return spawnSync(process.execPath, [SCRIPT, input], { encoding: 'utf8' });
  };
  const clean = await run(['西瓜', '排行榜']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(JSON.parse(clean.stdout).underivable.length, 0);
  const broken = await run(['西瓜', '排行榜', '㐀㐁']);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /1 word\(s\) have no derivable hint/);
  assert.deepEqual(
    JSON.parse(broken.stdout).underivable.map(({ word }) => word),
    ['㐀㐁'],
  );
}, 60_000);
