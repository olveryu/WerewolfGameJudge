#!/usr/bin/env node
/**
 * Copy the highest-attempt copy of every file in a merged by-pattern artifact
 * download into one directory, keeping relative paths (see
 * scripts/lib/latestAttempt.mjs).
 *
 *   node scripts/select-latest-attempt.mjs --in blob-report-attempts --out all-blob-reports
 *
 * Logs the attempt chosen for each file. Fails when `--in` holds no file: the
 * consumer of `--out` needs at least one.
 */

import { constants } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { describeSelection, latestAttemptFiles } from './lib/latestAttempt.mjs';

const { values } = parseArgs({
  options: { in: { type: 'string' }, out: { type: 'string' } },
  strict: true,
});
if (!values.in || !values.out) {
  throw new Error('[select-latest-attempt] --in and --out are required');
}

const selection = await latestAttemptFiles(values.in);
if (selection.size === 0) {
  throw new Error(`[select-latest-attempt] no attempt-<n> files under ${values.in}`);
}
for (const line of describeSelection(selection)) {
  console.log(line);
}
for (const [relativePath, { file }] of selection) {
  const target = path.join(values.out, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  // COPYFILE_EXCL: `--out` starts empty; an existing file is a caller bug.
  await copyFile(file, target, constants.COPYFILE_EXCL);
}
