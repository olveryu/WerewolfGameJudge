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

/** An Rng that returns `value` every time; randomIntInclusive(1, n) maps it to a ticket. */
const fixedRng = (value: number) => () => value;

describe('pickDrawbluffTargetLength', () => {
  it('weights each band by how far it trails the fullest band', () => {
    // Counts 2/1/0 give weights 1/2/3 (tickets 1, 2–3, 4–6 of 6).
    const history = ['憋屁', '被门夹了', '偷吃了外卖'];
    expect(pickDrawbluffTargetLength(history, fixedRng(0))).toEqual({ min: 2, max: 4 });
    expect(pickDrawbluffTargetLength(history, fixedRng(0.2))).toEqual({ min: 5, max: 9 });
    expect(pickDrawbluffTargetLength(history, fixedRng(0.99))).toEqual({ min: 10, max: 32 });
  });

  it('picks every band evenly from an empty history', () => {
    expect(pickDrawbluffTargetLength([], fixedRng(0))).toEqual({ min: 2, max: 4 });
    expect(pickDrawbluffTargetLength([], fixedRng(0.5))).toEqual({ min: 5, max: 9 });
    expect(pickDrawbluffTargetLength([], fixedRng(0.99))).toEqual({ min: 10, max: 32 });
  });

  it('counts history outside the 2–32 rule in the nearest band', () => {
    // One prompt of 33 characters and one of 1: counts 1/0/1, weights 1/2/1.
    const history = ['一'.repeat(33), '屁'];
    expect(pickDrawbluffTargetLength(history, fixedRng(0.3))).toEqual({ min: 5, max: 9 });
    expect(pickDrawbluffTargetLength(history, fixedRng(0.99))).toEqual({ min: 10, max: 32 });
  });
});

describe('Drawbluff provider', () => {
  it('sends the target length and adult flag, and keeps a prompt inside the band', async () => {
    const candidate = { word: '憋屁', category: ADULT_CATEGORY.id, potentialIssues: [] };
    const fetchImpl = respondWith({ candidates: [candidate] });
    // History counts 0/1/1 give weights 2/1/1; ticket 1 of 4 is the short band.
    const result = await createDrawbluffWordProvider(
      'test-key',
      fetchImpl,
      fixedRng(0),
    ).generateBatch(ADULT_CATEGORY, {
      words: ['偷吃了外卖', '我是草船借箭上的小兵'],
      categoryNames: ['测试分类'],
    });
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
      createDrawbluffWordProvider('test-key', fetchImpl, fixedRng(0)).generateBatch(
        ADULT_CATEGORY,
        {
          words: [],
          categoryNames: [],
        },
      ),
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
