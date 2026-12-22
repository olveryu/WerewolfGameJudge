/** Drawbluff prompt validation and independent review contracts. */
import { describe, expect, it } from 'vitest';

import { TEST_WORD_CATEGORY } from '../../../../test/wordCategories';
import {
  isDrawbluffReviewAccepted,
  parseDrawbluffCandidates,
  parseDrawbluffReviews,
} from '../wordEditorial';

const candidate = {
  word: '我是草船借箭上的小兵',
  category: TEST_WORD_CATEGORY.id,
  potentialIssues: [],
} as const;
const review = {
  word: candidate.word,
  reason: '典故换了小兵视角，画面明确又好笑。',
  qualityChecks: {
    isDrawable: true,
    isUnderstandable: true,
    isCategoryAccurate: true,
    isAppropriate: true,
    isPlayfulOriginalPrompt: true,
  },
};

describe('Drawbluff editorial contracts', () => {
  it('accepts English letters and Chinese numerals in a prompt', () => {
    const words = ['蹭了邻居家的WiFi', '一口气吃了三碗饭'];
    const parsed = parseDrawbluffCandidates(
      { candidates: words.map((word) => ({ ...candidate, word })) },
      TEST_WORD_CATEGORY.id,
    );
    expect(parsed.map(({ word }) => word)).toEqual(words);
  });

  it.each(['等了3天终于等到你', '等了３天终于等到你'])(
    'rejects Arabic digits, including full-width ones, in %s',
    (word) => {
      expect(() =>
        parseDrawbluffCandidates({ candidates: [{ ...candidate, word }] }, TEST_WORD_CATEGORY.id),
      ).toThrow('阿拉伯数字');
    },
  );

  it('stores full-width Chinese punctuation and treats width variants as one prompt', () => {
    const parsed = parseDrawbluffCandidates(
      {
        candidates: [
          { ...candidate, word: '我爸去蹦迪,第二天拄着拐去上班' },
          { ...candidate, word: '我爸去蹦迪，第二天拄着拐去上班' },
        ],
      },
      TEST_WORD_CATEGORY.id,
    );
    expect(parsed.map(({ word }) => word)).toEqual(['我爸去蹦迪，第二天拄着拐去上班']);
    // A reviewer echoing the half-width form still matches the candidate it reviews.
    expect(
      parseDrawbluffReviews(
        { reviews: [{ ...review, word: '我爸去蹦迪,第二天拄着拐去上班' }] },
        parsed,
      ).map(({ word }) => word),
    ).toEqual(['我爸去蹦迪，第二天拄着拐去上班']);
  });

  it('requires the playful-original check and rejects a prompt that fails it', () => {
    const candidates = parseDrawbluffCandidates({ candidates: [candidate] }, TEST_WORD_CATEGORY.id);
    expect(parseDrawbluffReviews({ reviews: [review] }, candidates)).toEqual([review]);
    const { isPlayfulOriginalPrompt: _omitted, ...withoutStyle } = review.qualityChecks;
    expect(() =>
      parseDrawbluffReviews({ reviews: [{ ...review, qualityChecks: withoutStyle }] }, candidates),
    ).toThrow();
    expect(isDrawbluffReviewAccepted(review)).toBe(true);
    expect(
      isDrawbluffReviewAccepted({
        ...review,
        qualityChecks: { ...review.qualityChecks, isPlayfulOriginalPrompt: false },
      }),
    ).toBe(false);
  });
});
