/** The one gacha mutation a user_stats row remembers, so a resent request replays its result. */

import { z } from 'zod';

const GACHA_MUTATION_OPERATIONS = ['open', 'exchange'] as const;
export type GachaMutationOperation = (typeof GACHA_MUTATION_OPERATIONS)[number];

const lastGachaMutationSchema = z.strictObject({
  key: z.uuid(),
  operation: z.enum(GACHA_MUTATION_OPERATIONS),
  /** Canonical JSON of the request's business fields; a reused key with other fields is a conflict. */
  requestJson: z.string(),
  /** Decoded by the caller with the engine contract for `operation`. */
  response: z.unknown(),
});

export type LastGachaMutation = z.infer<typeof lastGachaMutationSchema>;

/**
 * Parse `user_stats.last_gacha_mutation`. Only this worker writes the column, so malformed content
 * is a bug and throws instead of being treated as "no previous mutation".
 */
export function parseLastGachaMutation(raw: string | null): LastGachaMutation | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error('[FAIL-FAST] user_stats.last_gacha_mutation contains invalid JSON', {
      cause: error,
    });
  }
  return lastGachaMutationSchema.parse(value);
}

export function serializeLastGachaMutation(mutation: LastGachaMutation): string {
  return JSON.stringify(mutation);
}
