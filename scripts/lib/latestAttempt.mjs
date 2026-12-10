/**
 * Latest-attempt selection for CI artifacts that a job uploads again when it
 * is re-run.
 *
 * Producers write their files under `attempt-<GITHUB_RUN_ATTEMPT>/` and upload
 * them under an artifact name ending in `-attempt-<GITHUB_RUN_ATTEMPT>`, so
 * every attempt's artifact survives under its own name. Consumers download
 * them by pattern with `merge-multiple`, which extracts every artifact into
 * the same directory (also when only one artifact matches) and keeps the
 * attempts apart by their top-level directory:
 *
 *   <dir>/attempt-1/failure-bundle-3.json   (shard 3 failed)
 *   <dir>/attempt-2/failure-bundle-3.json   (shard 3 re-run)
 *   <dir>/attempt-1/failure-bundle-4.json   (shard 4 not re-run)
 *
 * Producers keep a file's path below `attempt-<n>/` identical across attempts
 * (the E2E blob report therefore sets a fixed per-shard file name).
 *
 * Per relative file path the highest attempt wins. Neither the artifact ID nor
 * the listing order decides: download-artifact resolves a repeated artifact
 * name to the highest artifact ID, and IDs are not ordered by attempt.
 */

import { readdir } from 'node:fs/promises';
import path from 'node:path';

const ATTEMPT_DIR = /^attempt-([1-9]\d*)$/;

async function listFiles(root, relative = '') {
  const files = [];
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(root, child)));
    } else if (entry.isFile()) {
      files.push(child);
    } else {
      throw new Error(
        `[latest-attempt] ${path.join(root, child)} is neither a file nor a directory`,
      );
    }
  }
  return files;
}

/**
 * Map each relative file path to its copy from the highest attempt:
 * `Map<relativePath, { attempt, attemptDir, file }>`, sorted by path, where
 * `attemptDir` is the attempt directory the copy came from and `file` its
 * full path. A missing `dir` means the download matched no artifact and
 * yields an empty map; a top-level entry that is not an `attempt-<n>`
 * directory throws.
 */
export async function latestAttemptFiles(dir) {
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
    const match = entry.isDirectory() ? ATTEMPT_DIR.exec(entry.name) : null;
    if (!match) {
      throw new Error(
        `[latest-attempt] ${path.join(dir, entry.name)} is not an attempt-<n> directory`,
      );
    }
    const attempt = Number(match[1]);
    const attemptDir = path.join(dir, entry.name);
    for (const relativePath of await listFiles(attemptDir)) {
      const current = latest.get(relativePath);
      if (!current || current.attempt < attempt) {
        latest.set(relativePath, {
          attempt,
          attemptDir,
          file: path.join(attemptDir, relativePath),
        });
      }
    }
  }
  return new Map([...latest].sort(([a], [b]) => a.localeCompare(b)));
}

/** One log line per selected file, for the consuming job's log. */
export function describeSelection(selection) {
  return [...selection].map(
    ([relativePath, { attempt }]) => `[latest-attempt] ${relativePath}: attempt ${attempt}`,
  );
}
