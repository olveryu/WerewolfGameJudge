import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'vitest';

import { describeSelection, latestAttemptArtifacts } from './latestAttempt.mjs';

const SELECT_SCRIPT = fileURLToPath(new URL('../select-latest-attempt.mjs', import.meta.url));

function writeFile(dir, relativePath, content) {
  const target = path.join(dir, relativePath);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

test('latestAttemptArtifacts picks the highest attempt per base by number, not by name order', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  for (const name of [
    'blob-report-1-attempt-2',
    'blob-report-1-attempt-10',
    'blob-report-1-attempt-9',
    'blob-report-2-attempt-1',
    'blob-report-single-attempt-3',
  ]) {
    mkdirSync(path.join(dir, name));
  }
  const selection = await latestAttemptArtifacts(dir);
  assert.deepEqual(
    [...selection].map(([base, { attempt, dir: artifactDir }]) => [
      base,
      attempt,
      path.basename(artifactDir),
    ]),
    [
      ['blob-report-1', 10, 'blob-report-1-attempt-10'],
      ['blob-report-2', 1, 'blob-report-2-attempt-1'],
      ['blob-report-single', 3, 'blob-report-single-attempt-3'],
    ],
  );
  assert.deepEqual(describeSelection(selection).length, 3);
  assert.match(describeSelection(selection)[0], /blob-report-1: attempt 10 /);
});

test('latestAttemptArtifacts reads an absent download as empty and throws on stray entries', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  assert.equal((await latestAttemptArtifacts(path.join(dir, 'absent'))).size, 0);
  mkdirSync(path.join(dir, 'blob-report-1'));
  await assert.rejects(latestAttemptArtifacts(dir), /blob-report-1 is not a <base>-attempt-<n>/);
  const zeroDir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  mkdirSync(path.join(zeroDir, 'blob-report-1-attempt-0'));
  await assert.rejects(latestAttemptArtifacts(zeroDir), /attempt-0 is not a <base>-attempt-<n>/);
  const fileDir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  writeFile(fileDir, 'blob-report-1-attempt-1', 'x');
  await assert.rejects(latestAttemptArtifacts(fileDir), /is not a <base>-attempt-<n>/);
});

const execFileAsync = promisify(execFile);

test('select-latest-attempt copies each base highest attempt into one flat directory', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'select-latest-'));
  const input = path.join(dir, 'in');
  writeFile(input, 'blob-report-1-attempt-1/report-01.zip', 'shard 1 attempt 1');
  writeFile(input, 'blob-report-1-attempt-2/report-01.zip', 'shard 1 attempt 2');
  writeFile(input, 'blob-report-2-attempt-1/report-02.zip', 'shard 2 attempt 1');
  const output = path.join(dir, 'out');
  const { stdout } = await execFileAsync(process.execPath, [
    SELECT_SCRIPT,
    '--in',
    input,
    '--out',
    output,
  ]);
  assert.deepEqual(readdirSync(output).sort(), ['report-01.zip', 'report-02.zip']);
  assert.equal(readFileSync(path.join(output, 'report-01.zip'), 'utf8'), 'shard 1 attempt 2');
  assert.match(stdout, /blob-report-1: attempt 2 /);
  assert.match(stdout, /blob-report-2: attempt 1 /);
});

test('select-latest-attempt fails on an empty download and on a file name two artifacts share', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'select-latest-'));
  await assert.rejects(
    execFileAsync(process.execPath, [
      SELECT_SCRIPT,
      '--in',
      path.join(dir, 'none'),
      '--out',
      path.join(dir, 'o1'),
    ]),
    /no <base>-attempt-<n> artifact/,
  );
  const input = path.join(dir, 'in');
  writeFile(input, 'blob-report-1-attempt-1/report.zip', 'a');
  writeFile(input, 'blob-report-2-attempt-1/report.zip', 'b');
  await assert.rejects(
    execFileAsync(process.execPath, [SELECT_SCRIPT, '--in', input, '--out', path.join(dir, 'o2')]),
    /EEXIST/,
  );
  await assert.rejects(
    execFileAsync(process.execPath, [SELECT_SCRIPT, '--in', input]),
    /--in and --out are required/,
  );
});
