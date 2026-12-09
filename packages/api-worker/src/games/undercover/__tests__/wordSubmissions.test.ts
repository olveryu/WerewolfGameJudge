/**
 * The Undercover submission adapter reviews a pair under its D1 category: the model reads the
 * category's current name from `word_categories`, and a category gone since ingestion fails.
 */
import { wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { seedWordCategory } from '../../../../test/wordCategories';
import { WordCategoryNotFoundError } from '../../../platform/wordSupply/categories';
import type { UndercoverWordCandidate } from '../wordEditorial';
import { undercoverSubmissionAdapter } from '../wordSubmissions';

afterEach(() => {
  vi.unstubAllGlobals();
});

function candidateIn(category: string): UndercoverWordCandidate {
  return {
    wordA: '冬季',
    wordB: '夏季',
    category: wordCategoryIdSchema.parse(category),
    commonTraits: ['共同特点甲', '共同特点乙'],
    differences: ['不同特点甲', '不同特点乙'],
    potentialIssues: [],
  };
}

const review = {
  wordA: '冬季',
  wordB: '夏季',
  qualityChecks: {
    isFamiliar: true,
    hasSimilarFamiliarity: true,
    hasSharedDescriptions: true,
    hasDistinctDescriptions: true,
    isNotSynonymOrSubset: true,
    isPlayableBothWays: true,
    isCategoryAccurate: true,
    isAppropriate: true,
    isFactuallyCertain: true,
  },
  commonTraits: ['共同特点甲', '共同特点乙'],
  differences: ['不同特点甲', '不同特点乙'],
  reason: '模拟审核，双方共性与区别明确。',
};

const requestSchema = z.object({
  contents: z.tuple([z.object({ parts: z.tuple([z.object({ text: z.string() })]) })]),
});

describe('undercover submission review', () => {
  it("sends the category's current D1 name to the model", async () => {
    const category = await seedWordCategory('undercover', '季节审核');
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: JSON.stringify({ reviews: [review] }) }] },
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchImpl);
    const [result] = await undercoverSubmissionAdapter.review(env, [candidateIn(category.id)], {});
    expect(result?.review.passed).toBe(true);
    const request = requestSchema.parse(
      JSON.parse(z.string().parse(fetchImpl.mock.calls[0]?.[1]?.body)),
    );
    expect(JSON.parse(request.contents[0].parts[0].text)).toMatchObject({
      category: category.id,
      categoryName: '季节审核',
    });
  });

  it('fails a pair whose category no longer exists, before calling the model', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchImpl);
    await expect(
      undercoverSubmissionAdapter.review(env, [candidateIn('deletedCategory')], {}),
    ).rejects.toBeInstanceOf(WordCategoryNotFoundError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
