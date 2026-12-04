/** A value Sentry can filter on: flat, serialisable, never free text that varies per room. */
export type InvariantContextValue = string | number | boolean | null | readonly string[];

/**
 * A broken model invariant: a bug in how a game projects its state, never a user error.
 *
 * Throwers do not log: the error boundary that catches it reports it once through
 * `handleError`, which records `context` as Structured Logs attributes and a Sentry context.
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
