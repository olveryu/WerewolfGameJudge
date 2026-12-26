import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

/**
 * Failure bundle reporter.
 *
 * For every test whose final outcome is `unexpected` (failed after all
 * retries) or `flaky` (failed at least once, then passed on a retry), this
 * reporter writes one machine-readable bundle per shard:
 *
 *   failure-bundles/failure-bundle-<shard>.json
 *   failure-bundles/contexts/<key>-error-context.md   (verbatim, when present)
 *
 * The JSON is the first thing to read when an e2e run goes red — it carries
 * the spec, title, status, error and attachment inventory without opening a
 * trace. The PR failure digest (scripts/e2e-failure-digest.mjs) renders these
 * bundles into the PR comment. A bundle is written on every run, with an
 * empty `failures` list when everything is green: CI uploads each attempt's
 * bundle under an attempt-suffixed name and the digest reads each shard's
 * highest attempt, so a green re-run must yield a bundle that says so.
 *
 * The bundle also carries Playwright's run status, so a run that failed
 * outside any test (webServer, globalSetup, a worker crash) is not read as
 * green.
 *
 * runId / shard come from the environment so CI can stamp them
 * (E2E_BUNDLE_RUN_ID, E2E_BUNDLE_SHARD); local runs default to local / 0.
 * E2E_BUNDLE_DIR overrides the output directory, which is emptied first.
 */

export interface FailureAttachment {
  name: string;
  contentType: string;
}

export interface FailureAttempt {
  retry: number;
  status: TestResult['status'];
  errorMessage?: string;
}

export interface FailureRecord {
  specFile: string;
  line?: number;
  title: string;
  fullTitle: string;
  projectName: string;
  status: 'failed' | 'timedOut' | 'interrupted' | 'skipped' | 'flaky';
  retry: number;
  durationMs: number;
  errorMessage: string;
  errorStack?: string;
  /** Every attempt's status and error, in order — a flaky record shows the
   * failed attempts that preceded the passing retry, not just the last one. */
  attempts: FailureAttempt[];
  attachments: FailureAttachment[];
  /** Bundle-relative path of the verbatim error-context file, when captured. */
  errorContextFile?: string;
}

export interface FailureBundle {
  runId: string;
  shardIndex: string;
  generatedAt: string;
  /** Playwright's overall run status. `failed` with no failures means the run
   * failed outside any test (webServer, globalSetup, a worker crash). */
  runStatus: FullResult['status'];
  failures: FailureRecord[];
}

interface PendingRecord {
  record: FailureRecord;
  errorContext?: { file: string; text: string };
}

interface CollectedTest {
  test: TestCase;
  results: TestResult[];
}

/**
 * Pick the attempt whose result should be recorded. Playwright fires
 * onTestEnd per attempt and a test's outcome is only final at onEnd, so the
 * decision happens there: for a hard failure the last attempt carries the
 * definitive error; for a flaky test the error and error-context live on the
 * last failed attempt, not on the passing retry.
 */
export function pickRecordableResult(
  outcome: string,
  results: TestResult[],
): TestResult | undefined {
  if (results.length === 0) {
    return undefined;
  }
  if (outcome === 'flaky') {
    const failedAttempts = results.filter((r) => r.status !== 'passed' && r.status !== 'skipped');
    return failedAttempts[failedAttempts.length - 1] ?? results[results.length - 1];
  }
  return results[results.length - 1];
}

// Built from the char code so the pattern itself carries no literal control
// character in source (Playwright error messages embed raw ESC sequences).
const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '');
}

/** Stable, filesystem-safe key for one test: spec basename + title hash + retry.
 * The project name feeds the hash so two projects running the same spec and
 * title never collide on the context file name. */
export function failureKey(
  specFile: string,
  fullTitle: string,
  retry: number,
  projectName = '',
): string {
  const hash = createHash('sha1').update(`${projectName}::${fullTitle}`).digest('hex').slice(0, 10);
  const base = path.basename(specFile).replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${base}-${hash}-r${retry}`;
}

function toFailureStatus(status: TestResult['status']): FailureRecord['status'] {
  switch (status) {
    case 'failed':
    case 'timedOut':
    case 'interrupted':
    case 'skipped':
      return status;
    case 'passed':
      // Unreachable for a recordable result: buildFailureRecord is only
      // called for unexpected/flaky outcomes, whose picked attempt did not
      // pass. Bucketed as 'failed' rather than fabricating a pass record.
      return 'failed';
  }
}

/** titlePath() carries empty root segments for file-level tests; drop them. */
export function fullTitleOf(test: TestCase): string {
  return test.titlePath().filter(Boolean).join(' › ');
}

export function buildFailureRecord(
  test: TestCase,
  result: TestResult,
  allResults: TestResult[] = [result],
  errorContextFile?: string,
): FailureRecord {
  const outcome = test.outcome();
  const firstError = result.errors[0] ?? result.error;
  const record: FailureRecord = {
    specFile: path.relative(process.cwd(), test.location.file) || test.location.file,
    line: firstError?.location?.line ?? test.location.line,
    title: test.title,
    fullTitle: fullTitleOf(test),
    projectName: test.parent.project()?.name ?? '',
    status: outcome === 'flaky' ? 'flaky' : toFailureStatus(result.status),
    retry: result.retry,
    durationMs: result.duration,
    errorMessage: stripAnsi(firstError?.message ?? 'Unknown error'),
    attempts: allResults.map((r) => {
      const attemptError = r.errors[0] ?? r.error;
      const attempt: FailureAttempt = { retry: r.retry, status: r.status };
      if (attemptError?.message) {
        attempt.errorMessage = stripAnsi(attemptError.message);
      }
      return attempt;
    }),
    attachments: result.attachments.map((a) => ({ name: a.name, contentType: a.contentType })),
  };
  if (firstError?.stack) {
    record.errorStack = stripAnsi(firstError.stack);
  }
  if (errorContextFile) {
    record.errorContextFile = errorContextFile;
  }
  return record;
}

class FailureBundleReporter implements Reporter {
  private collected = new Map<string, CollectedTest>();

  onTestEnd(test: TestCase, result: TestResult): void {
    const entry = this.collected.get(test.id) ?? { test, results: [] };
    entry.results.push(result);
    this.collected.set(test.id, entry);
  }

  // Errors propagate: Playwright reports a throwing reporter as a run error
  // and fails the run, so a missing bundle never passes silently.
  async onEnd(result: FullResult): Promise<void> {
    const pending: PendingRecord[] = [];
    for (const { test, results } of this.collected.values()) {
      const outcome = test.outcome();
      if (outcome !== 'unexpected' && outcome !== 'flaky') {
        continue;
      }
      const picked = pickRecordableResult(outcome, results);
      if (!picked) {
        continue;
      }
      let errorContext: PendingRecord['errorContext'];
      const contextAttachment = picked.attachments.find((a) => a.name === 'error-context');
      if (contextAttachment?.path) {
        const key = failureKey(
          test.location.file,
          fullTitleOf(test),
          picked.retry,
          test.parent.project()?.name ?? '',
        );
        errorContext = {
          file: `contexts/${key}-error-context.md`,
          text: await readFile(contextAttachment.path, 'utf8'),
        };
      }
      pending.push({
        record: buildFailureRecord(test, picked, results, errorContext?.file),
        errorContext,
      });
    }
    const outDir = process.env.E2E_BUNDLE_DIR ?? 'failure-bundles';
    // Start from an empty directory, as Playwright's blob reporter does, so a
    // previous local run leaves no stale context files behind.
    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    const bundle: FailureBundle = {
      runId: process.env.E2E_BUNDLE_RUN_ID ?? 'local',
      shardIndex: process.env.E2E_BUNDLE_SHARD ?? '0',
      generatedAt: new Date().toISOString(),
      runStatus: result.status,
      failures: pending.map((p) => p.record),
    };
    // The bundle is written first, so the directory is non-empty only when it
    // holds a bundle: an upload of a run whose bundle failed finds no files
    // and fails, and a context file that failed to write is a bundle
    // reference the digest cannot resolve.
    await writeFile(
      path.join(outDir, `failure-bundle-${bundle.shardIndex}.json`),
      `${JSON.stringify(bundle, null, 2)}\n`,
      'utf8',
    );
    const contexts = pending.flatMap(({ errorContext }) => (errorContext ? [errorContext] : []));
    if (contexts.length > 0) {
      await mkdir(path.join(outDir, 'contexts'), { recursive: true });
    }
    for (const { file, text } of contexts) {
      await writeFile(path.join(outDir, file), text, 'utf8');
    }
  }
}

export default FailureBundleReporter;
