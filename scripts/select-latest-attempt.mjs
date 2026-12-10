#!/usr/bin/env node
/**
 * Copy the files of the highest attempt of every artifact in a by-pattern
 * download into one flat directory (see scripts/lib/latestAttempt.mjs).
 *
 *   node scripts/select-latest-attempt.mjs --in blob-report-attempts --out all-blob-reports
 *
 * Logs the attempt chosen for each artifact. Fails when `--in` holds no
 * artifact (the consumer of `--out` needs at least one) and when two selected
 * artifacts carry a file of the same name.
 */

import { constants } from 'node:fs';
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { describeSelection, latestAttemptArtifacts } from './lib/latestAttempt.mjs';

const { values } = parseArgs({
  options: { in: { type: 'string' }, out: { type: 'string' } },
  strict: true,
});
if (!values.in || !values.out) {
  throw new Error('[select-latest-attempt] --in and --out are required');
}

const selection = await latestAttemptArtifacts(values.in);
if (selection.size === 0) {
  throw new Error(`[select-latest-attempt] no <base>-attempt-<n> artifact under ${values.in}`);
}
for (const line of describeSelection(selection)) {
  console.log(line);
}
await mkdir(values.out, { recursive: true });
for (const { dir } of selection.values()) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile()) {
      throw new Error(`[select-latest-attempt] ${path.join(dir, entry.name)} is not a file`);
    }
    // COPYFILE_EXCL: two artifacts writing the same file name is a naming bug.
    await copyFile(
      path.join(dir, entry.name),
      path.join(values.out, entry.name),
      constants.COPYFILE_EXCL,
    );
  }
}
