/** Pair identity and exact independent review contracts. */
import { describe, expect, it } from 'vitest';

import { OTHER_TEST_WORD_CATEGORY, TEST_WORD_CATEGORY } from '../../../../test/wordCategories';
import {
  getUndercoverPairId,
  isUndercoverReviewAccepted,
  parseUndercoverCandidates,
  parseUndercoverReviews,
} from '../wordEditorial';

const candidate = {
  wordA: '牛奶',
  wordB: '豆浆',
  category: TEST_WORD_CATEGORY.id,
  commonTraits: ['早餐常喝', '可热可冷'],
  differences: ['来源不同', '味道不同'],
  potentialIssues: [],
};
const review = {
  wordA: '牛奶',
  wordB: '豆浆',
  commonTraits: ['早餐饮料', '可以加糖'],
  differences: ['动植物来源', '蛋白质来源'],
  reason: '两种词语都常见，描述有共性也能区分。',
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
};

describe('Undercover editorial contracts', () => {
  it('still reads complete 30-pair stored packs and their old-order reviews', () => {
    const material = Array.from({ length: 30 }, (_, index) => ({
      ...candidate,
      wordA: `测试甲${index}`,
      wordB: `测试乙${index}`,
    }));
    const parsed = parseUndercoverCandidates({ candidates: material }, TEST_WORD_CATEGORY.id);
    const reviews = parsed.map(({ wordA, wordB }) => ({ ...review, wordA, wordB }));
    expect(parsed).toHaveLength(30);
    expect(parseUndercoverReviews({ reviews }, parsed)).toEqual(reviews);
    expect(() =>
      parseUndercoverReviews({ reviews: [...reviews, ...reviews.slice(0, 1)] }, [
        ...parsed,
        ...parsed.slice(0, 1),
      ]),
    ).toThrow();
    expect(() =>
      parseUndercoverCandidates({ candidates: [...material, candidate] }, TEST_WORD_CATEGORY.id),
    ).toThrow();
  });

  it('keeps strict batch parsing for stored material even when another pair is valid', () => {
    expect(() =>
      parseUndercoverCandidates(
        {
          candidates: [candidate, { ...candidate, commonTraits: ['不足'] }],
        },
        TEST_WORD_CATEGORY.id,
      ),
    ).toThrow();
  });

  it('deduplicates swapped and traditional words with a category-independent identity', async () => {
    const parsed = parseUndercoverCandidates(
      { candidates: [candidate, { ...candidate, wordA: '豆漿', wordB: '牛奶' }] },
      TEST_WORD_CATEGORY.id,
    );
    expect(parsed).toHaveLength(1);
    expect(await getUndercoverPairId('豆漿', '牛奶')).toBe(
      await getUndercoverPairId('牛奶', '豆浆'),
    );
    expect(() =>
      parseUndercoverCandidates(
        { candidates: [{ ...candidate, wordB: '牛奶' }] },
        TEST_WORD_CATEGORY.id,
      ),
    ).toThrow('identical');
    expect(() =>
      parseUndercoverCandidates({ candidates: [candidate] }, OTHER_TEST_WORD_CATEGORY.id),
    ).toThrow('category');
  });
  it('requires exact review coverage and rejects uncertain or unsupported approvals', () => {
    const candidates = parseUndercoverCandidates(
      { candidates: [candidate] },
      TEST_WORD_CATEGORY.id,
    );
    expect(parseUndercoverReviews({ reviews: [review] }, candidates)).toHaveLength(1);
    expect(() => parseUndercoverReviews({ reviews: [] }, candidates)).toThrow('count');
    expect(() =>
      parseUndercoverReviews({ reviews: [{ ...review, wordA: '咖啡' }] }, candidates),
    ).toThrow('pair');
    expect(isUndercoverReviewAccepted(review)).toBe(true);
    expect(
      isUndercoverReviewAccepted({
        ...review,
        qualityChecks: { ...review.qualityChecks, isFactuallyCertain: false },
      }),
    ).toBe(false);
    expect(isUndercoverReviewAccepted({ ...review, commonTraits: ['好喝', '好喝'] })).toBe(false);
  });
});
