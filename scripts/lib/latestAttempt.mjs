/**
 * Latest-attempt selection for CI artifacts that a job uploads again when it
 * is re-run.
 *
 * Producers name each such artifact `<base>-attempt-<GITHUB_RUN_ATTEMPT>`, so
 * every attempt's artifact survives under its own name. Consumers download
 * them by pattern without `merge-multiple`, which puts each artifact in a
 * directory of its own name:
 *
 *   <dir>/failure-bundle-3-attempt-1/   (shard 3 failed)
 *   <dir>/failure-bundle-3-attempt-2/   (shard 3 re-run)
 *   <dir>/failure-bundle-4-attempt-1/   (shard 4 not re-run)
 *
 * Per base name the highest attempt wins. Neither the artifact ID nor the
 * listing order decides: download-artifact keeps the highest artifact ID per
 * name, and artifact IDs are not ordered by attempt.
 */

import { readdir } from 'node:fs/promises';
import path from 'node:path';

const ATTEMPT_ARTIFACT = /^(.+)-attempt-([1-9]\d*)$/;

/**
 * Map each artifact base name to the directory of its highest attempt:
 * `Map<base, { attempt, dir }>`. A missing `dir` means the download matched
 * no artifact and yields an empty map; an entry that is not a directory named
 * `<base>-attempt-<n>` throws.
 */
export async function latestAttemptArtifacts(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return new Map();
    }
    throw error;
  }
  const latest = new Map();
  for (const entry of entries) {
    const match = entry.isDirectory() ? ATTEMPT_ARTIFACT.exec(entry.name) : null;
    if (!match) {
      throw new Error(
        `[latest-attempt] ${path.join(dir, entry.name)} is not a <base>-attempt-<n> artifact directory`,
      );
    }
    const [, base, attemptText] = match;
    const attempt = Number(attemptText);
    const current = latest.get(base);
    if (!current || current.attempt < attempt) {
      latest.set(base, { attempt, dir: path.join(dir, entry.name) });
    }
  }
  return new Map([...latest].sort(([a], [b]) => a.localeCompare(b)));
}

/** One log line per selected artifact, for the consuming job's log. */
export function describeSelection(selection) {
  return [...selection].map(
    ([base, { attempt, dir }]) => `[latest-attempt] ${base}: attempt ${attempt} (${dir})`,
  );
}
