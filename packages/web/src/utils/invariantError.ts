import type { ErrorEvent, EventHint } from '@sentry/react';

/** A value Sentry can filter on: flat, serialisable, never free text that varies per room. */
export type InvariantContextValue = string | number | boolean | null | readonly string[];

/**
 * A broken model invariant: a bug in how a game projects its state, never a user error.
 *
 * Throwers do not log. Whichever path reports it first (React's `onCaughtError` for a render
 * throw, or `handleError` in a route error element), Sentry keeps that one event and drops the
 * rest as already captured; `invariantEventForSentry` in `beforeSend` gives that event the
 * context, so every path files the same issue. `handleError` also writes the context into
 * Structured Logs with its handler label.
 */
export class InvariantError extends Error {
  override readonly name = 'InvariantError';

  constructor(
    /** Stable wording with no seat numbers or labels: it is the Sentry fingerprint. */
    message: string,
    readonly context: Readonly<Record<string, InvariantContextValue>>,
  ) {
    super(message);
  }
}

/**
 * Sentry `beforeSend`: the one place an `InvariantError` event gets its filterable fields — the
 * `invariant` context, a `game` tag when the context names one, and a fingerprint of the class
 * and its stable message. The fingerprint names the class rather than a handler label because
 * the event that survives deduplication may come from React's handler, which has no label.
 */
export function invariantEventForSentry(event: ErrorEvent, hint: EventHint): ErrorEvent {
  const error = hint.originalException;
  if (!(error instanceof InvariantError)) return event;
  const { context } = error;
  return {
    ...event,
    contexts: { ...event.contexts, invariant: context },
    tags: typeof context.game === 'string' ? { ...event.tags, game: context.game } : event.tags,
    fingerprint: [error.name, error.message],
  };
}
