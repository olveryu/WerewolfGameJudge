/**
 * 猜猜我是谁本局复盘：文档由真实引擎打完的一局生成，断言块序列与关键事实；
 * 贡献按阶段 × 观看者断言可用性、分享与确认。
 */
import {
  type ForeheadResultRow,
  type ForeheadState,
  getForeheadCard,
} from '@game-judge/game-engine/games/forehead/public';

import { getForeheadCardArt } from '@/games/forehead/model/cardArt';
import {
  answerForeheadTestAsk,
  buildForeheadTestLobby,
  endForeheadTestGame,
  playForeheadTestMove,
  removeForeheadTestSeat,
  startForeheadTestGame,
  tieForeheadTestGame,
  viewForeheadAs,
} from '@/test-utils/foreheadState';
import { viewerFor } from '@/test-utils/roomViewer';

import { foreheadReview } from '../foreheadReview';
import { toForeheadReviewDocument } from '../toForeheadReviewDocument';

const VIEWERS = ['host', 'seated', 'spectator'] as const;

const playing = (firstSeat?: number) =>
  startForeheadTestGame(buildForeheadTestLobby({ humans: 4 }), firstSeat);
const ended = () => endForeheadTestGame(playing());

function rowsOf(state: ForeheadState): readonly ForeheadResultRow[] {
  if (state.phase.kind !== 'ended') throw new Error('expected an ended game');
  return state.phase.result.rows;
}

const documentOf = (state: ForeheadState, viewer = 'host') =>
  toForeheadReviewDocument({ state: viewForeheadAs(state, viewer), roomCode: '1234' });

/** Each seat's result line, by seat number. */
function standingsOf(state: ForeheadState) {
  const blocks = documentOf(state).pages[0]?.blocks;
  const ranking = blocks?.find((block) => block.kind === 'cardRanking');
  if (!ranking) throw new Error('expected rankings');
  return {
    ranked: ranking.rows.filter((row) => row.rank !== null),
    unranked: ranking.rows.filter((row) => row.rank === null),
  };
}

describe('toForeheadReviewDocument', () => {
  it('names the champion, then every seat with its card, place and cost', () => {
    const state = ended();
    const names = rowsOf(state).map((row) => getForeheadCard(row.cardId).name);
    expect(documentOf(state)).toMatchObject({
      roundKey: 'game-1',
      kicker: '第 1 局 · 动物',
      fileStem: 'forehead-1234-1',
      pages: [
        {
          key: 'result',
          label: null,
          blocks: [
            {
              kind: 'cardRanking',
              note: '罚签越少越靠前，同数并列',
              rows: [
                {
                  seat: 0,
                  rank: 1,
                  displayName: '房主',
                  card: names[0],
                  artwork: getForeheadCardArt(rowsOf(state)[0]!.cardId),
                  detail: '提问 1 · 猜错 0',
                  penalty: 1,
                },
                {
                  seat: 1,
                  rank: 2,
                  displayName: '小明',
                  card: names[1],
                  detail: '提问 3 · 猜错 0',
                  penalty: 3,
                },
                {
                  seat: 3,
                  rank: 2,
                  displayName: '小雨',
                  card: names[3],
                  detail: '提问 2 · 猜错 1',
                  penalty: 3,
                },
                {
                  seat: 2,
                  displayName: '小林',
                  card: names[2],
                  rank: null,
                  detail: '提问 0 · 猜错 0',
                  penalty: 0,
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it('is the same document for every viewer, also for one who only watched', () => {
    const state = ended();
    expect(documentOf(state, 'visitor')).toEqual(documentOf(state, 'host'));
  });

  it('ranks each tied champion once and marks a test game', () => {
    const tied = tieForeheadTestGame(
      startForeheadTestGame(buildForeheadTestLobby({ themes: ['animals', 'jobs'] })),
    );
    const document = documentOf(tied);
    expect(document.kicker).toBe('第 1 局 · 动物、职业');
    expect(document.pages[0]?.blocks[0]).toMatchObject({
      kind: 'cardRanking',
      rows: ['房主', '小明', '机器人3号', '机器人4号'].map((displayName, seat) => ({
        seat,
        displayName,
        rank: 1,
        penalty: 1,
      })),
      note: '测试局，不计战绩和奖励',
    });
  });

  it('crowns a champion who guessed right without asking, at 0 枚罚签', () => {
    const state = endForeheadTestGame(playForeheadTestMove(playing(0), 'solve', false));
    expect(standingsOf(state).ranked[0]).toMatchObject({
      rank: 1,
      card: getForeheadCard(rowsOf(state)[0]!.cardId).name,
      detail: '提问 0 · 猜错 0',
      penalty: 0,
    });
  });

  it('keeps what a removed seat had already paid, and the place of one removed after solving', () => {
    const asked = answerForeheadTestAsk(playing(2), true);
    const withoutThird = removeForeheadTestSeat(asked, 2);
    const solved = playForeheadTestMove(withoutThird, 'solve');
    const state = endForeheadTestGame(removeForeheadTestSeat(solved, 3));
    const { ranked, unranked } = standingsOf(state);
    expect(unranked?.find((row) => row.seat === 2)).toMatchObject({
      rank: null,
      detail: '提问 1 · 猜错 0',
      penalty: 1,
    });
    expect(ranked.find((row) => row.seat === 3)).toMatchObject({
      rank: 1,
      tag: '已退出',
      card: getForeheadCard(rowsOf(state)[3]!.cardId).name,
      detail: '提问 1 · 猜错 0',
      penalty: 1,
    });
  });

  it('keys every game by its own sequence', () => {
    // Nobody is removed from the first game, so its table is still full for the second.
    const firstGame = tieForeheadTestGame(playing());
    const secondGame = endForeheadTestGame(startForeheadTestGame(firstGame));
    expect(documentOf(secondGame)).toMatchObject({
      roundKey: 'game-2',
      kicker: '第 2 局 · 动物',
      fileStem: 'forehead-1234-2',
    });
  });

  it('fails fast for a game that has not ended', () => {
    expect(() => documentOf(playing())).toThrow('[FAIL-FAST]');
  });
});

describe('foreheadReview', () => {
  it.each([
    ['lobby', () => buildForeheadTestLobby()],
    ['playing', playing],
  ])('has nothing to review in %s', (_phase, build) => {
    const state = viewForeheadAs(build(), 'host');
    for (const audience of VIEWERS) {
      expect(
        foreheadReview.resolve({ state, viewer: viewerFor(audience), roomCode: '1234' }),
      ).toEqual({ kind: 'notEnded' });
    }
  });

  it.each(VIEWERS)('opens the ended review to the %s, shareable and unconfirmed', (audience) => {
    const state = viewForeheadAs(ended(), 'visitor');
    expect(
      foreheadReview.resolve({ state, viewer: viewerFor(audience), roomCode: '1234' }),
    ).toEqual({
      kind: 'available',
      document: toForeheadReviewDocument({ state, roomCode: '1234' }),
      sharing: { isAllowed: true },
      confirmation: null,
    });
  });
});
