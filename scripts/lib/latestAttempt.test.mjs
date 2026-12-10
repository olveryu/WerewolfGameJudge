import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'vitest';

import { describeSelection, latestAttemptFiles } from './latestAttempt.mjs';

const SELECT_SCRIPT = fileURLToPath(new URL('../select-latest-attempt.mjs', import.meta.url));
const execFileAsync = promisify(execFile);

function writeFile(dir, relativePath, content) {
  const target = path.join(dir, relativePath);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

test('latestAttemptFiles picks the highest attempt per file by number, not by name order', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  writeFile(dir, 'attempt-2/report-1.zip', 'a2');
  writeFile(dir, 'attempt-10/report-1.zip', 'a10');
  writeFile(dir, 'attempt-9/report-1.zip', 'a9');
  writeFile(dir, 'attempt-1/report-2.zip', 'a1');
  writeFile(dir, 'attempt-3/contexts/x-error-context.md', 'ctx');
  const selection = await latestAttemptFiles(dir);
  assert.deepEqual(
    [...selection].map(([file, { attempt, attemptDir }]) => [
      file,
      attempt,
      path.basename(attemptDir),
    ]),
    [
      [path.join('contexts', 'x-error-context.md'), 3, 'attempt-3'],
      ['report-1.zip', 10, 'attempt-10'],
      ['report-2.zip', 1, 'attempt-1'],
    ],
  );
  assert.equal(readFileSync(selection.get('report-1.zip').file, 'utf8'), 'a10');
  assert.deepEqual(describeSelection(selection).slice(1), [
    '[latest-attempt] report-1.zip: attempt 10',
    '[latest-attempt] report-2.zip: attempt 1',
  ]);
});

test('latestAttemptFiles reads an absent download as empty and throws on stray entries', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  assert.equal((await latestAttemptFiles(path.join(dir, 'absent'))).size, 0);
  // A file at the top level: an artifact that was not written under attempt-<n>/.
  writeFile(dir, 'report-1.zip', 'x');
  await assert.rejects(latestAttemptFiles(dir), /report-1\.zip is not an attempt-<n> directory/);
  const zeroDir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  writeFile(zeroDir, 'attempt-0/report-1.zip', 'x');
  await assert.rejects(latestAttemptFiles(zeroDir), /attempt-0 is not an attempt-<n> directory/);
  const linkDir = mkdtempSync(path.join(tmpdir(), 'latest-attempt-'));
  mkdirSync(path.join(linkDir, 'attempt-1'));
  symlinkSync('/nonexistent', path.join(linkDir, 'attempt-1', 'report-1.zip'));
  await assert.rejects(
    latestAttemptFiles(linkDir),
    /report-1\.zip is neither a file nor a directory/,
  );
});

test('select-latest-attempt copies each file from its highest attempt into one directory', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'select-latest-'));
  const input = path.join(dir, 'in');
  writeFile(input, 'attempt-1/report-1.zip', 'shard 1 attempt 1');
  writeFile(input, 'attempt-2/report-1.zip', 'shard 1 attempt 2');
  writeFile(input, 'attempt-1/report-2.zip', 'shard 2 attempt 1');
  const output = path.join(dir, 'out');
  const { stdout } = await execFileAsync(process.execPath, [
    SELECT_SCRIPT,
    '--in',
    input,
    '--out',
    output,
  ]);
  assert.deepEqual(readdirSync(output).sort(), ['report-1.zip', 'report-2.zip']);
  assert.equal(readFileSync(path.join(output, 'report-1.zip'), 'utf8'), 'shard 1 attempt 2');
  assert.match(stdout, /report-1\.zip: attempt 2/);
  assert.match(stdout, /report-2\.zip: attempt 1/);
});

test('select-latest-attempt fails on an empty download, a non-empty output and missing options', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'select-latest-'));
  await assert.rejects(
    execFileAsync(process.execPath, [
      SELECT_SCRIPT,
      '--in',
      path.join(dir, 'none'),
      '--out',
      path.join(dir, 'o1'),
    ]),
    /no attempt-<n> files/,
  );
  const input = path.join(dir, 'in');
  writeFile(input, 'attempt-1/report-1.zip', 'a');
  const output = path.join(dir, 'o2');
  writeFile(output, 'report-1.zip', 'already here');
  await assert.rejects(
    execFileAsync(process.execPath, [SELECT_SCRIPT, '--in', input, '--out', output]),
    /EEXIST/,
  );
  await assert.rejects(
    execFileAsync(process.execPath, [SELECT_SCRIPT, '--in', input]),
    /--in and --out are required/,
  );
});
