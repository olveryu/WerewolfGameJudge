/**
 * errorPipeline — Unified error handling for catch blocks
 *
 * Replaces the repetitive pattern of isAbortError guard → log → Sentry → user feedback
 * with a single `handleError(err, opts)` call. Classifies errors into:
 *   - **abort**: AbortError from fetch/navigation — log.warn only, no Sentry, no UI
 *   - **expected**: User input / rate-limit / known HTTP status — log.warn + UI feedback, no Sentry
 *   - **unexpected**: Everything else — log.error + Sentry + UI feedback
 *
 * Also provides `fireAndForget()` for promise rejections that need the same
 * classification but no UI (background tasks).
 * Does NOT replace `AuthContext.handleAuthError` (which uses `setError` state, not a toast).
 */

import * as Sentry from '@sentry/react';

import { NETWORK_ERROR } from '@/config/errorMessages';
import { showAlert } from '@/utils/alert';
import { type ErrorAlertAction, showActionAlert, showErrorToast } from '@/utils/alertPresets';
import { getErrorMessage, isAbortError, isNetworkError } from '@/utils/errorUtils';
import { InvariantError } from '@/utils/invariantError';

import type { Logger as ModuleLogger } from './logger';

type Logger = Pick<ModuleLogger, 'error' | 'warn'>;

type Feedback = 'alert' | 'toast' | ErrorAlertAction | false;

/** Options for `handleError()` */
interface HandleErrorOptions {
  /** Descriptive label for UI feedback. */
  label: string;
  /** Override a private UI label for logs and error grouping. */
  diagnosticLabel?: string;

  /** Logger instance — pass the module's named logger (e.g. `roomSessionLog`) */
  logger: Logger;

  /**
   * HTTP status codes considered "expected" (skip Sentry).
   * Common: [401, 403, 429]. Merged with built-in abort/expected checks.
   */
  expectedCodes?: number[];

  /**
   * UI feedback, titled `${label}失败` with the message under it:
   * - 'toast' (default): an error toast; the user can carry on and retry in place
   * - 'alert': a modal alert with 确定, only when the toast cannot stand in (the alert is the
   *   screen's only way on)
   * - an `ErrorAlertAction`: a modal alert whose only key is the action the message asks for
   * - false: no UI (background work, or the caller shows the failure in place)
   */
  feedback?: Feedback;

  /**
   * Custom feedback message. Defaults to `getErrorMessage(err)`.
   */
  alertMessage?: string;

  /**
   * Custom predicate to classify additional errors as "expected".
   * Return true to skip Sentry but still show UI feedback.
   */
  isExpected?: (err: unknown) => boolean;
}

/**
 * Extract HTTP status code from error shapes commonly seen in the codebase:
 * - `{ status: number }` (fetch Response-like)
 * - `{ code: number | string }` (PostgrestError-like)
 */
function extractStatusCode(err: unknown): number | undefined {
  if (err == null || typeof err !== 'object') return undefined;
  if ('status' in err && typeof err.status === 'number') return err.status;
  if ('code' in err && typeof err.code === 'string') {
    const parsed = Number(err.code);
    if (!Number.isNaN(parsed) && parsed >= 100 && parsed < 600) return parsed;
  }
  return undefined;
}

/**
 * Unified error handler — replaces repetitive catch block patterns.
 *
 * Usage:
 * ```ts
 * try {
 *   await client.startNight();
 * } catch (err) {
 *   handleError(err, { label: '开始夜晚', logger: roomScreenLog });
 * }
 * ```
 */
export function handleError(err: unknown, opts: HandleErrorOptions): void {
  const { logger, expectedCodes, alertMessage, isExpected } = opts;
  const label = opts.diagnosticLabel ?? opts.label;
  // Room exceptions may embed a private target in the message, stack, cause or invariant context.
  // Classify the original locally, but only forward a controlled failure to diagnostics.
  const diagnostic = opts.diagnosticLabel ? new Error(`${label} failed`) : err;
  const feedbackMode: Feedback = opts.feedback ?? 'toast';

  // ── Abort: log.warn only, no Sentry, no UI ──
  if (isAbortError(err)) {
    logger.warn(`[${label}] aborted`, {}, diagnostic);
    return;
  }

  // ── Network error: log.warn, no Sentry, show network-specific message ──
  if (isNetworkError(err)) {
    logger.warn(`[${label}] network error`, {}, diagnostic);
    // An action key (reload / leave) would only strand an offline user; retrying in place is the fix.
    showFeedback(
      typeof feedbackMode === 'object' ? 'toast' : feedbackMode,
      opts.label,
      NETWORK_ERROR,
    );
    return;
  }

  // ── Expected: HTTP status code match ──
  const statusCode = extractStatusCode(err);
  const isExpectedByCode =
    statusCode !== undefined && expectedCodes !== undefined && expectedCodes.includes(statusCode);

  // ── Expected: custom predicate ──
  const isExpectedByPredicate = isExpected?.(err) === true;

  const expected = isExpectedByCode || isExpectedByPredicate;

  if (expected) {
    logger.warn(`[${label}] expected error`, {}, diagnostic);
  } else {
    // A broken invariant's context goes on the line's attributes next to the logger's
    // `exception.*` fields. The Sentry event gets the same context in `beforeSend`
    // (`invariantEventForSentry`), whichever path reports the error first.
    logger.error(
      `[${label}] unexpected error`,
      diagnostic instanceof InvariantError ? diagnostic.context : {},
      diagnostic,
    );
    Sentry.withScope((scope) => {
      scope.setTag('handler', label);
      if (statusCode !== undefined) scope.setTag('http.status_code', statusCode);
      scope.setFingerprint([label, getErrorMessage(diagnostic)]);
      Sentry.captureException(diagnostic);
    });
  }

  showFeedback(feedbackMode, opts.label, alertMessage ?? getErrorMessage(err));
}

function showFeedback(mode: Feedback, label: string, message: string): void {
  if (mode === false) return;
  const title = `${label}失败`;
  if (mode === 'toast') showErrorToast(title, message);
  else if (mode === 'alert') showAlert(title, message);
  else showActionAlert(title, message, mode);
}
