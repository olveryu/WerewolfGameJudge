import {
  type DrawGuessState,
  projectDrawGuessStateForUser,
} from '@game-judge/game-engine/games/drawguess/public';

import { assertReviewDocument } from '@/features/room/review/assertReviewDocument';
import { buildDrawGuessTestState, playDrawGuessTestGame } from '@/test-utils/drawguessState';

import {
  type DrawGuessDrawingLoader,
  toDrawGuessReviewDocument,
} from '../toDrawGuessReviewDocument';

const loadDrawing = vi.fn<DrawGuessDrawingLoader>(async () => ({
  kind: 'loaded' as const,
  dataUri: 'data:image/png;base64,AA==',
}));
function review(state: DrawGuessState) {
  return toDrawGuessReviewDocument({
    state: projectDrawGuessStateForUser(state, state.hostUserId),
    roomCode: 'ABCD',
    loadDrawing,
  });
}

describe('toDrawGuessReviewDocument', () => {
  const ended = playDrawGuessTestGame([
    { guessers: [1, 2], filesDrawing: true },
    { guessers: [0, 2, 3], filesDrawing: false },
    { guessers: [], filesDrawing: true },
    { guessers: [1], filesDrawing: false },
  ]);
  const document = review(ended);
  it('ranks the whole table by final totals with only first place emphasized', () => {
    assertReviewDocument(document);
    expect(document).toMatchObject({
      roundKey: 'game-1',
      kicker: '第 1 局 · 终局',
      fileStem: 'drawguess-ABCD-1',
    });
    expect(document.pages.map((page) => page.key)).toEqual([
      'standings',
      ...ended.turnHistory.map((turn) => `turn-${turn.turnIndex}`),
    ]);
    expect(document.pages[0]?.blocks).toMatchObject([
      {
        kind: 'drawingStandings',
        rows: [
          { rank: 1, seat: 1, displayName: '小雨', total: 392 },
          { rank: 2, seat: 2, displayName: '机器人3号', total: 384, tag: '机器人' },
          { rank: 3, seat: 0, displayName: '阿杰', total: 314 },
          { rank: 4, seat: 3, displayName: '机器人4号', total: 286, tag: '机器人' },
        ],
      },
    ]);
    expect(review(playDrawGuessTestGame([])).pages[0]?.blocks[0]).toMatchObject({
      rows: [0, 1, 2, 3].map((seat) => ({ seat, rank: 1, total: 0 })),
    });
  });
  it('keeps drawing loading lazy and the guess order separate from final standings', async () => {
    const [image, answers] = document.pages[1]!.blocks;
    if (image?.kind !== 'image') throw new Error('Missing drawing');
    expect(image).toMatchObject({
      caption: '第 1 轮 · 阿杰 作画',
      assetId: ended.turnHistory[0]!.entryId,
      aspectRatio: 4 / 3,
    });
    const signal = new AbortController().signal;
    expect(loadDrawing).not.toHaveBeenCalled();
    await image.load(signal);
    expect(loadDrawing).toHaveBeenCalledWith(image.assetId, signal);
    expect(answers).toMatchObject({
      kind: 'drawingResult',
      result: {
        word: '大熊猫',
        zeroed: null,
        artistPoints: ended.turnHistory[0]!.roundScores[0],
        correct: [
          { seat: 1, points: 196 },
          { seat: 2, points: 192 },
        ],
      },
    });
  });
  it('keeps zeroed and missed turns distinct, even without a filed picture', () => {
    expect(document.pages[2]?.blocks).toMatchObject([
      { kind: 'paragraph', caption: '第 2 轮 · 小雨 作画', text: '未提交画作', isMissing: true },
      {
        result: {
          word: '火锅',
          artistPoints: 0,
          zeroed: '3 人全猜中 · 画手本轮得分清零',
          correct: [
            { seat: 0, points: 196 },
            { seat: 2, points: 192 },
            { seat: 3, points: 188 },
          ],
        },
      },
    ]);
    expect(document.pages[3]?.blocks[1]).toMatchObject({
      result: { word: '风筝', zeroed: null, correct: [] },
    });
  });
  it('separates per-picture receipts, per-artist receipts and global totals', () => {
    const state: DrawGuessState = {
      ...ended,
      turnHistory: ended.turnHistory.map((turn) => {
        if (turn.turnIndex === 0)
          return { ...turn, reactionsBySeat: { 1: 'flower', 2: 'egg', 3: 'tomato' } };
        if (turn.turnIndex === 1) return { ...turn, reactionsBySeat: { 0: 'tomato', 2: 'flower' } };
        if (turn.turnIndex === 4) return { ...turn, reactionsBySeat: { 1: 'egg' } };
        return turn;
      }),
    };
    const { pages } = review(state);
    const ranking = pages[0]?.blocks[0];
    if (ranking?.kind !== 'drawingStandings') throw new Error('Missing drawing ranking');
    expect(ranking.counts).toEqual({ flower: 2, egg: 2, tomato: 2 });
    expect(ranking.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ seat: 0, received: { flower: 1, egg: 2, tomato: 1 } }),
        expect.objectContaining({ seat: 1, received: { flower: 1, egg: 0, tomato: 1 } }),
      ]),
    );
    expect(pages[1]?.blocks[1]).toMatchObject({ counts: { flower: 1, egg: 1, tomato: 1 } });
  });
  it('rejects unfinished games and filed drawings missing media', () => {
    expect(() => review(buildDrawGuessTestState())).toThrow(
      '[FAIL-FAST] DrawGuess review built during lobby',
    );
    const [first, ...rest] = ended.turnHistory;
    expect(() =>
      review({ ...ended, turnHistory: [{ ...first!, pngEntry: null }, ...rest] }),
    ).toThrow('[FAIL-FAST] DrawGuess turn 0 drawing');
  });
});
