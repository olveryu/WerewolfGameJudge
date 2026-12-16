/** Drawbluff generation steers prompt length and audience; review sees the audience too. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { TEST_WORD_CATEGORY } from '../../../../test/wordCategories';
import { type DrawbluffWordCandidate, pickDrawbluffTargetLength } from '../wordEditorial';
import { createDrawbluffWordProvider } from '../wordProvider';

afterEach(() => vi.restoreAllMocks());

const ADULT_CATEGORY = { ...TEST_WORD_CATEGORY, isAdult: true };

function respondWith(body: unknown) {
  return vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(body) }] } }],
    }),
  );
}

function sentPayload(fetchImpl: ReturnType<typeof respondWith>) {
  const body = z
    .object({ contents: z.array(z.object({ parts: z.array(z.object({ text: z.string() })) })) })
    .parse(JSON.parse(z.string().parse(fetchImpl.mock.calls[0]?.[1]?.body)));
  return z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(z.string().parse(body.contents[0]?.parts[0]?.text)));
}

describe('pickDrawbluffTargetLength', () => {
  it('targets the length band the category history has fewest prompts in', () => {
    expect(pickDrawbluffTargetLength([])).toEqual({ min: 2, max: 4 });
    expect(pickDrawbluffTargetLength(['憋屁', '被门夹了', '蹭了邻居家的WiFi'])).toEqual({
      min: 5,
      max: 9,
    });
    expect(pickDrawbluffTargetLength(['憋屁', '偷吃了外卖'])).toEqual({ min: 10, max: 32 });
  });

  it('counts a twenty-two character prompt in the long band', () => {
    expect(
      pickDrawbluffTargetLength([
        '一二三四五六七八九十一二三四五六七八九十一二',
        '憋屁',
        '偷吃了外卖',
      ]),
    ).toEqual({ min: 2, max: 4 });
  });
});

describe('Drawbluff provider', () => {
  it('sends the target length and adult flag, and keeps a prompt inside the band', async () => {
    const candidate = { word: '憋屁', category: ADULT_CATEGORY.id, potentialIssues: [] };
    const fetchImpl = respondWith({ candidates: [candidate] });
    const result = await createDrawbluffWordProvider('test-key', fetchImpl).generateBatch(
      ADULT_CATEGORY,
      { words: ['偷吃了外卖', '我是草船借箭上的小兵'], categoryNames: ['测试分类'] },
    );
    expect(result.candidates).toEqual([candidate]);
    expect(sentPayload(fetchImpl)).toMatchObject({
      isAdult: true,
      targetLength: { min: 2, max: 4 },
    });
  });

  it('rejects a generated prompt outside the target band', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchImpl = respondWith({
      candidates: [
        { word: '我是草船借箭上的小兵', category: ADULT_CATEGORY.id, potentialIssues: [] },
      ],
    });
    await expect(
      createDrawbluffWordProvider('test-key', fetchImpl).generateBatch(ADULT_CATEGORY, {
        words: [],
        categoryNames: [],
      }),
    ).rejects.toThrow('allCandidatesRejected');
  });

  it('sends the adult flag to review', async () => {
    const candidate: DrawbluffWordCandidate = {
      word: '偷吃了外卖',
      category: TEST_WORD_CATEGORY.id,
      potentialIssues: [],
    };
    const review = {
      word: candidate.word,
      reason: '画面明确，好笑。',
      qualityChecks: {
        isDrawable: true,
        isUnderstandable: true,
        isCategoryAccurate: true,
        isAppropriate: true,
        isPlayfulOriginalPrompt: true,
      },
    };
    const fetchImpl = respondWith({ reviews: [review] });
    await expect(
      createDrawbluffWordProvider('test-key', fetchImpl).reviewBatch(TEST_WORD_CATEGORY, [
        candidate,
      ]),
    ).resolves.toEqual([review]);
    expect(sentPayload(fetchImpl)).toMatchObject({ isAdult: false, categoryName: '测试分类' });
  });
});
