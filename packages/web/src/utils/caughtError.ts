/**
 * The error shapes a `catch` receives in the web client: an `Error`, or a `DOMException` from a
 * platform API (`fetch`, `HTMLMediaElement.play()`, `AbortSignal`).
 *
 * Browsers and Node put `DOMException.prototype` on `Error.prototype`'s chain, so `instanceof
 * Error` already holds for it there. Vitest's jsdom environment installs jsdom's window globals,
 * whose `DOMException` comes from the jsdom realm while `Error` is the Node realm's, so the
 * explicit `DOMException` check keeps the same values classified as errors under test.
 */
export type CaughtError = Error | DOMException;

/** Whether a caught value is an error with `name`, `message` and `cause`. */
export function isCaughtError(value: unknown): value is CaughtError {
  return value instanceof Error || value instanceof DOMException;
}
