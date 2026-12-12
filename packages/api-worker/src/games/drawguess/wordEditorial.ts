/** Editorial-only DrawGuess word material; review records never enter room snapshots. */
import {
  type WordCategoryId,
  wordCategoryIdSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { z } from 'zod';

import { type AiContext, AiOutputValidationError } from '../../platform/ai/aiError';
import { parseGeneratedCandidateBatch } from '../../platform/wordSupply/generatedCandidates';
import { canonicalizeDrawGuessWord, drawGuessWordSchema } from './wordCanonical';

// 每次模型调用只生成一个：一次一个、精益求精（用户 2026-11-15 定）。
export const DRAWGUESS_WORD_BATCH_LIMIT = 1;
export const DRAWGUESS_WORD_PROMPT_VERSION = 'drawguess-generation-v6';
export const DRAWGUESS_WORD_REVIEW_VERSION = 'drawguess-review-v7';
// Existing workflow checkpoints and published packs can contain up to 30 items.
const STORED_BATCH_LIMIT = 30;

const explanationSchema = z.string().trim().min(2).max(180);
const reviewExplanationSchema = z.string().trim().min(2).max(1000);
const difficultySchema = z.enum(['easy', 'medium', 'hard']);

export const drawGuessCandidateSchema = z.strictObject({
  word: drawGuessWordSchema,
  category: wordCategoryIdSchema,
  difficulty: difficultySchema,
  potentialIssues: z.array(explanationSchema).max(4),
});
export type DrawGuessWordCandidate = z.output<typeof drawGuessCandidateSchema>;
export const drawGuessCandidatesSchema = z.strictObject({
  candidates: z.array(drawGuessCandidateSchema).max(DRAWGUESS_WORD_BATCH_LIMIT),
});

const qualityChecksSchema = z.strictObject({
  isConcreteAndDrawable: z.boolean(),
  isSimplifiedChinese: z.boolean(),
  isLengthValid: z.boolean(),
  isCategoryAccurate: z.boolean(),
  isAppropriate: z.boolean(),
  isUnambiguous: z.boolean(),
  isHintCorrect: z.boolean(),
});
export const drawGuessReviewsSchema = z.strictObject({
  reviews: z
    .array(
      z.strictObject({
        word: drawGuessWordSchema,
        reason: reviewExplanationSchema,
        qualityChecks: qualityChecksSchema,
      }),
    )
    .max(DRAWGUESS_WORD_BATCH_LIMIT),
});
export type DrawGuessWordReview = z.output<typeof drawGuessReviewsSchema>['reviews'][number];

/** Stable identity is the canonical word alone; pinyin/category never affect identity. */
export async function getDrawGuessWordId(word: string): Promise<string> {
  const canonical = canonicalizeDrawGuessWord(word);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return `drawguess:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

function normalizeDrawGuessCandidate(
  candidate: DrawGuessWordCandidate,
  category: WordCategoryId,
): DrawGuessWordCandidate {
  if (candidate.category !== category)
    throw new AiOutputValidationError('categoryMismatch', 'DrawGuess generated category mismatch', [
      'category',
    ]);
  return { ...candidate, word: canonicalizeDrawGuessWord(candidate.word) };
}

/** Only model generation may reject individual candidates and return a validation summary. */
export function decodeGeneratedDrawGuessCandidates(
  value: unknown,
  category: WordCategoryId,
  context: AiContext,
) {
  return parseGeneratedCandidateBatch(value, {
    limit: DRAWGUESS_WORD_BATCH_LIMIT,
    context,
    parseCandidate: (item) =>
      normalizeDrawGuessCandidate(drawGuessCandidateSchema.parse(item), category),
    getIdentity: ({ word }) => word,
  });
}

/** Strictly validate all material before storage, then remove batch duplicates. */
export function parseDrawGuessCandidates(
  value: unknown,
  category: WordCategoryId,
): DrawGuessWordCandidate[] {
  const seen = new Set<string>();
  const { candidates } = drawGuessCandidatesSchema
    .extend({ candidates: z.array(drawGuessCandidateSchema).max(STORED_BATCH_LIMIT) })
    .parse(value);
  return candidates.flatMap((item) => {
    const candidate = normalizeDrawGuessCandidate(item, category);
    if (seen.has(candidate.word)) return [];
    seen.add(candidate.word);
    return [candidate];
  });
}

/** Reviews must cover the exact ordered candidates, never silently omit or substitute. */
export function parseDrawGuessReviews(
  value: unknown,
  candidates: readonly DrawGuessWordCandidate[],
): DrawGuessWordReview[] {
  const { reviews } = drawGuessReviewsSchema
    .extend({
      reviews: z.array(drawGuessReviewsSchema.shape.reviews.element).max(STORED_BATCH_LIMIT),
    })
    .parse(value);
  if (reviews.length !== candidates.length)
    throw new AiOutputValidationError('reviewCountMismatch', 'DrawGuess review count mismatch');
  return reviews.map((review, index) => {
    const candidate = candidates[index];
    const word = canonicalizeDrawGuessWord(review.word);
    if (candidate === undefined || word !== candidate.word)
      throw new AiOutputValidationError('reviewIdentityMismatch', 'DrawGuess review word mismatch');
    return { ...review, word };
  });
}

/** Every quality check must pass; uncertainty in any single check rejects the word. */
export function isDrawGuessReviewAccepted(review: DrawGuessWordReview): boolean {
  return Object.values(review.qualityChecks).every(Boolean);
}
