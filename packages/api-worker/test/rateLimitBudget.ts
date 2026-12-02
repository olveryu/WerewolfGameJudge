/**
 * Rate-limit budgets under test, and how many attempts are certain to exhaust one.
 *
 * The limits mirror `[[ratelimits]]` in wrangler.test.toml. The local limiter counts in windows
 * aligned to the wall clock (`floor(now / period)`), not from a key's first request, so a burst
 * that starts just before a window boundary is split over two budgets and may exhaust neither.
 * `2 × limit + 1` attempts cannot be split that way: whatever falls before the boundary is at
 * most `limit`, which leaves more than `limit` for the window after it.
 */

/** `ROOM_LOOKUP_LIMITER`: room directory lookups and socket upgrades per user. */
export const ROOM_LOOKUP_LIMIT = 30;

/** `ANONYMOUS_SIGNUP_LIMITER`: anonymous sign-ups per client address. */
export const ANONYMOUS_SIGNUP_LIMIT = 5;

/** `AI_ASSISTANT_LIMITER`: assistant asks per user, across every game. */
export const AI_ASSISTANT_LIMIT = 10;

/** Attempts guaranteed to be refused at least once for a budget of `limit` per window. */
export function attemptsThatExhaust(limit: number): number {
  return 2 * limit + 1;
}
