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

const prompt = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .refine(
    (value) =>
      Array.from(value).every((character) => {
        const code = character.codePointAt(0);
        return code !== undefined && code >= 32 && code !== 127;
      }),
    '题目不能包含控制字符',
  )
  // Prompts sit among player-typed fake answers; digits are written as Chinese numerals.
  .refine((value) => !/[0-9]/.test(value), '题目不能包含阿拉伯数字');
const explanation = z.string().trim().min(2).max(180);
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
  context: AiContext,
) {
  return parseGeneratedCandidateBatch(value, {
    limit: DRAWBLUFF_WORD_BATCH_LIMIT,
    context,
    parseCandidate: (item) => normalizeCandidate(drawbluffCandidateSchema.parse(item), category),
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
