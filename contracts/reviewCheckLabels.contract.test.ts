import { describe, expect, it } from 'vitest';
import { type z } from 'zod';

import { decryptoReviewsSchema } from '../packages/api-worker/src/games/decrypto/wordEditorial';
import { drawbluffReviewsSchema } from '../packages/api-worker/src/games/drawbluff/wordEditorial';
import { drawGuessReviewsSchema } from '../packages/api-worker/src/games/drawguess/wordEditorial';
import { FIB_WORD_REVIEWS_JSON_SCHEMA } from '../packages/api-worker/src/games/fibking/wordProviders/candidate';
import { undercoverReviewsSchema } from '../packages/api-worker/src/games/undercover/wordEditorial';
import { REVIEW_CHECK_LABELS } from '../packages/web/src/routes/admin/words/reviewCheckLabels';

/** The admin submission drawer labels every review check the Worker's editorials emit. */

type ReviewsSchema = z.ZodObject<{
  reviews: z.ZodArray<z.ZodObject<{ qualityChecks: z.ZodObject }>>;
}>;
const checkKeys = (schema: ReviewsSchema) =>
  Object.keys(schema.shape.reviews.element.shape.qualityChecks.shape);

const WORKER_CHECKS: Readonly<Record<string, readonly string[]>> = {
  decrypto: checkKeys(decryptoReviewsSchema),
  drawbluff: checkKeys(drawbluffReviewsSchema),
  drawguess: checkKeys(drawGuessReviewsSchema),
  fibking: FIB_WORD_REVIEWS_JSON_SCHEMA.properties.reviews.items.properties.qualityChecks.required,
  undercover: checkKeys(undercoverReviewsSchema),
};

describe('admin review check labels', () => {
  it.each(Object.entries(WORKER_CHECKS))('labels every %s check', (_game, keys) => {
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !(key in REVIEW_CHECK_LABELS))).toEqual([]);
  });

  it('has no label for a check no Worker editorial emits', () => {
    const emitted = new Set(Object.values(WORKER_CHECKS).flat());
    expect(Object.keys(REVIEW_CHECK_LABELS).filter((key) => !emitted.has(key))).toEqual([]);
  });
});
