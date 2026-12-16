import {
  type WordCategoryId,
  wordCategoryIdSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { z } from 'zod';

import { type AiContext, AiOutputValidationError } from '../../platform/ai/aiError';
import { parseGeneratedCandidateBatch } from '../../platform/wordSupply/generatedCandidates';

export const DRAWBLUFF_WORD_BATCH_LIMIT = 1;
export const DRAWBLUFF_WORD_PROMPT_VERSION = 'drawbluff-generation-v2';
export const DRAWBLUFF_WORD_REVIEW_VERSION = 'drawbluff-review-v2';

const PROMPT_MAX_LENGTH = 32;

const prompt = z
  .string()
  .trim()
  .min(2)
  .max(PROMPT_MAX_LENGTH)
  .refine(
    (value) =>
      Array.from(value).every((character) => {
        const code = character.codePointAt(0);
        return code !== undefined && code >= 32 && code !== 127;
      }),
    '题目不能包含控制字符',
  )
  // Prompts sit among player-typed fake answers; digits are written as Chinese numerals.
  // A regex (not a refine) so the rule reaches submitters through the spec's JSON Schema.
  .regex(/^[^0-9]*$/, '题目不能包含阿拉伯数字');
const explanation = z.string().trim().min(2).max(180);

/**
 * Character-count bands a generated prompt aims for, covering every valid prompt length.
 * Generation makes one prompt per call, so the spread of lengths is decided here from the
 * category history, not left to the model.
 */
const DRAWBLUFF_LENGTH_BANDS = [
  { min: 2, max: 4 },
  { min: 5, max: 9 },
  { min: 10, max: PROMPT_MAX_LENGTH },
] as const;
export type DrawbluffLengthBand = (typeof DRAWBLUFF_LENGTH_BANDS)[number];

/** The band the history has fewest prompts in; ties go to the earlier (shorter) band. */
export function pickDrawbluffTargetLength(history: readonly string[]): DrawbluffLengthBand {
  const lengths = history.map((word) => Array.from(word).length);
  const tallies = DRAWBLUFF_LENGTH_BANDS.map((band) => ({
    band,
    count: lengths.filter((length) => length >= band.min && length <= band.max).length,
  }));
  return tallies.reduce((fewest, tally) => (tally.count < fewest.count ? tally : fewest)).band;
}
export const drawbluffCandidateSchema = z.strictObject({
  word: prompt,
  category: wordCategoryIdSchema,
  potentialIssues: z.array(explanation).max(4),
});
export type DrawbluffWordCandidate = z.output<typeof drawbluffCandidateSchema>;
export const drawbluffCandidatesSchema = z.strictObject({
  candidates: z.array(drawbluffCandidateSchema).max(DRAWBLUFF_WORD_BATCH_LIMIT),
});
export const drawbluffReviewsSchema = z.strictObject({
  reviews: z
    .array(
      z.strictObject({
        word: prompt,
        reason: explanation,
        qualityChecks: z.strictObject({
          isDrawable: z.boolean(),
          isUnderstandable: z.boolean(),
          isCategoryAccurate: z.boolean(),
          isAppropriate: z.boolean(),
          isPlayfulOriginalPrompt: z.boolean(),
        }),
      }),
    )
    .max(DRAWBLUFF_WORD_BATCH_LIMIT),
});
type DrawbluffReview = z.output<typeof drawbluffReviewsSchema>['reviews'][number];

function normalizeCandidate(
  candidate: DrawbluffWordCandidate,
  category: WordCategoryId,
): DrawbluffWordCandidate {
  if (candidate.category !== category)
    throw new AiOutputValidationError('categoryMismatch', 'Drawbluff generated category mismatch');
  return { ...candidate, word: prompt.parse(candidate.word.normalize('NFKC')) };
}

export async function getDrawbluffWordId(word: string): Promise<string> {
  const canonical = prompt.parse(word.normalize('NFKC'));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return `drawbluff:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function decodeGeneratedDrawbluffCandidates(
  value: unknown,
  category: WordCategoryId,
  targetLength: DrawbluffLengthBand,
  context: AiContext,
) {
  return parseGeneratedCandidateBatch(value, {
    limit: DRAWBLUFF_WORD_BATCH_LIMIT,
    context,
    parseCandidate: (item) => {
      const candidate = normalizeCandidate(drawbluffCandidateSchema.parse(item), category);
      const length = Array.from(candidate.word).length;
      if (length < targetLength.min || length > targetLength.max)
        throw new AiOutputValidationError(
          'lengthOutsideTarget',
          'Drawbluff generated prompt length outside target band',
          ['word'],
        );
      return candidate;
    },
    getIdentity: ({ word }) => word,
  });
}

export function parseDrawbluffCandidates(
  value: unknown,
  category: WordCategoryId,
): DrawbluffWordCandidate[] {
  const seen = new Set<string>();
  const parsed = drawbluffCandidatesSchema
    .extend({ candidates: z.array(drawbluffCandidateSchema).max(30) })
    .parse(value);
  return parsed.candidates.flatMap((item) => {
    const candidate = normalizeCandidate(item, category);
    if (seen.has(candidate.word)) return [];
    seen.add(candidate.word);
    return [candidate];
  });
}

export function parseDrawbluffReviews(
  value: unknown,
  candidates: readonly DrawbluffWordCandidate[],
): DrawbluffReview[] {
  const parsed = drawbluffReviewsSchema
    .extend({
      reviews: z.array(drawbluffReviewsSchema.shape.reviews.element).max(30),
    })
    .parse(value);
  if (parsed.reviews.length !== candidates.length)
    throw new AiOutputValidationError('reviewCountMismatch', 'Drawbluff review count mismatch');
  return parsed.reviews.map((review, index) => {
    const candidate = candidates[index];
    if (candidate === undefined || prompt.parse(review.word.normalize('NFKC')) !== candidate.word)
      throw new AiOutputValidationError('reviewIdentityMismatch', 'Drawbluff review word mismatch');
    return { ...review, word: candidate.word };
  });
}

export function isDrawbluffReviewAccepted(review: DrawbluffReview): boolean {
  return Object.values(review.qualityChecks).every(Boolean);
}
