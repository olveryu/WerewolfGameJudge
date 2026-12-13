/** Word identity and exact independent review contracts. */
import { describe, expect, it } from 'vitest';

import { OTHER_TEST_WORD_CATEGORY, TEST_WORD_CATEGORY } from '../../../../test/wordCategories';
import {
  getDrawGuessWordId,
  isDrawGuessReviewAccepted,
  parseDrawGuessCandidates,
  parseDrawGuessReviews,
} from '../wordEditorial';

const candidate = {
  word: '大熊猫',
  category: TEST_WORD_CATEGORY.id,
  difficulty: 'easy',
  potentialIssues: [],
} as const;
const review = {
  word: '大熊猫',
  qualityChecks: {
    isConcreteAndDrawable: true,
    isSimplifiedChinese: true,
    isLengthValid: true,
    isCategoryAccurate: true,
    isAppropriate: true,
    isUnambiguous: true,
    isHintCorrect: true,
  },
  reason: '常见动物，外形特征明确，好画好猜。',
};

describe('DrawGuess editorial contracts', () => {
  it('still reads complete 30-word stored packs and their old-order reviews', () => {
    const material = Array.from({ length: 30 }, (_, index) => ({
      ...candidate,
      word: `测试${String.fromCodePoint(0x4e00 + index)}`,
    }));
    const parsed = parseDrawGuessCandidates({ candidates: material }, TEST_WORD_CATEGORY.id);
    const reviews = parsed.map(({ word }) => ({ ...review, word }));
    expect(parsed).toHaveLength(30);
    expect(parseDrawGuessReviews({ reviews }, parsed)).toEqual(reviews);
    expect(() =>
      parseDrawGuessReviews({ reviews: [...reviews, ...reviews.slice(0, 1)] }, [
        ...parsed,
        ...parsed.slice(0, 1),
      ]),
    ).toThrow();
    expect(() =>
      parseDrawGuessCandidates({ candidates: [...material, candidate] }, TEST_WORD_CATEGORY.id),
    ).toThrow();
  });

  it('keeps strict batch parsing for stored material even when another candidate is valid', () => {
    expect(() =>
      parseDrawGuessCandidates(
        {
          candidates: [candidate, { ...candidate, word: 'bad!' }],
        },
        TEST_WORD_CATEGORY.id,
      ),
    ).toThrow();
  });

  it('derives identity from the canonical simplified word alone', async () => {
    expect(await getDrawGuessWordId('大熊貓')).toBe(await getDrawGuessWordId('大熊猫'));
    const parsed = parseDrawGuessCandidates(
      { candidates: [candidate, { ...candidate, word: '大熊貓' }] },
      TEST_WORD_CATEGORY.id,
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.word).toBe('大熊猫');
    expect(() =>
      parseDrawGuessCandidates({ candidates: [candidate] }, OTHER_TEST_WORD_CATEGORY.id),
    ).toThrow('category');
  });

  it('requires exact review coverage and rejects any failed quality check', () => {
    const candidates = parseDrawGuessCandidates({ candidates: [candidate] }, TEST_WORD_CATEGORY.id);
    expect(parseDrawGuessReviews({ reviews: [review] }, candidates)).toHaveLength(1);
    expect(() => parseDrawGuessReviews({ reviews: [] }, candidates)).toThrow('count');
    expect(() =>
      parseDrawGuessReviews({ reviews: [{ ...review, word: '长颈鹿' }] }, candidates),
    ).toThrow('word');
    expect(isDrawGuessReviewAccepted(review)).toBe(true);
    expect(
      isDrawGuessReviewAccepted({
        ...review,
        qualityChecks: { ...review.qualityChecks, isUnambiguous: false },
      }),
    ).toBe(false);
    expect(
      isDrawGuessReviewAccepted({
        ...review,
        qualityChecks: { ...review.qualityChecks, isHintCorrect: false },
      }),
    ).toBe(false);
  });
});
