/**
 * 猜猜我是谁本局复盘：文档由真实引擎打完的一局生成，断言块序列与关键事实；
 * 贡献按阶段 × 观看者断言可用性、分享与确认。
 */
import {
  type ForeheadResultRow,
  type ForeheadState,
  getForeheadCard,
} from '@game-judge/game-engine/games/forehead/public';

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
  const ranking = blocks?.find((block) => block.kind === 'ranking');
  if (!ranking) throw new Error('expected rankings');
  return { ranked: ranking.rows, unranked: blocks?.find((block) => block.kind === 'roster')?.rows };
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
            { kind: 'section', title: '本局配置' },
            { kind: 'configuration' },
            {
              kind: 'hero',
              headline: [{ kind: 'text', text: '冠军' }],
              tone: 'highlight',
              stamps: [
                { seat: 0, tone: 'highlight', title: names[0], caption: '房主', note: null },
              ],
              byline: '1 枚罚签 · 越少越靠前，同数并列',
            },
            {
              kind: 'ranking',
              variant: 'standings',
              rows: [
                {
                  seat: 0,
                  rank: 1,
                  displayName: '房主',
                  detail: `${names[0]} · 提问 1 · 猜错 0`,
                  value: '1 枚罚签',
                },
                {
                  seat: 1,
                  rank: 2,
                  displayName: '小明',
                  detail: `${names[1]} · 提问 3 · 猜错 0`,
                  value: '3 枚罚签',
                },
                {
                  seat: 3,
                  rank: 2,
                  displayName: '小雨',
                  detail: `${names[3]} · 提问 2 · 猜错 1`,
                  value: '3 枚罚签',
                },
              ],
            },
            { kind: 'section', title: '未上榜' },
            {
              kind: 'roster',
              columns: 1,
              rows: [
                {
                  seat: 2,
                  name: '小林',
                  role: names[2],
                  status: '退出',
                  detail: '提问 0 · 猜错 0 · 共 0 枚罚签',
                  statusTone: 'out',
                  isOut: false,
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

  it('stamps every tied champion and marks a test game', () => {
    const tied = tieForeheadTestGame(
      startForeheadTestGame(buildForeheadTestLobby({ themes: ['animals', 'jobs'] })),
    );
    const document = documentOf(tied);
    expect(document.kicker).toBe('第 1 局 · 动物、职业');
    expect(document.pages[0]?.blocks[2]).toMatchObject({
      kind: 'hero',
      headline: [{ kind: 'text', text: '4 人并列第一' }],
      stamps: ['房主', '小明', '机器人3号', '机器人4号'].map((caption, seat) => ({
        seat,
        caption,
      })),
      byline: '1 枚罚签 · 测试局，不计战绩和奖励',
    });
  });

  it('crowns a champion who guessed right without asking, at 0 枚罚签', () => {
    const state = endForeheadTestGame(playForeheadTestMove(playing(0), 'solve', false));
    expect(standingsOf(state).ranked[0]).toMatchObject({
      rank: 1,
      detail: `${getForeheadCard(rowsOf(state)[0]!.cardId).name} · 提问 0 · 猜错 0`,
      value: '0 枚罚签',
    });
    expect(documentOf(state).pages[0]?.blocks[2]).toMatchObject({
      byline: '0 枚罚签 · 越少越靠前，同数并列',
    });
  });

  it('keeps what a removed seat had already paid, and the place of one removed after solving', () => {
    const asked = answerForeheadTestAsk(playing(2), true);
    const withoutThird = removeForeheadTestSeat(asked, 2);
    const solved = playForeheadTestMove(withoutThird, 'solve');
    const state = endForeheadTestGame(removeForeheadTestSeat(solved, 3));
    const { ranked, unranked } = standingsOf(state);
    expect(unranked?.find((row) => row.seat === 2)).toMatchObject({
      status: '退出',
      detail: '提问 1 · 猜错 0 · 共 1 枚罚签',
    });
    expect(ranked.find((row) => row.seat === 3)).toMatchObject({
      rank: 1,
      tag: '已退出',
      detail: `${getForeheadCard(rowsOf(state)[3]!.cardId).name} · 提问 1 · 猜错 0`,
      value: '1 枚罚签',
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
