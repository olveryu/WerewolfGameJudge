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
function statusesOf(state: ForeheadState): readonly string[] {
  const roster = documentOf(state).pages[0]?.blocks.find((block) => block.kind === 'roster');
  if (roster === undefined) throw new Error('expected a roster');
  return roster.rows.map((row) => row.status);
}

describe('toForeheadReviewDocument', () => {
  it('names the champion, then every seat with its card, place and cost', () => {
    const state = ended();
    const names = rowsOf(state).map((row) => getForeheadCard(row.cardId).name);
    expect(documentOf(state)).toEqual({
      roundKey: 'game-1',
      kicker: '第 1 局 · 动物',
      fileStem: 'forehead-1234-1',
      footer: '本局复盘由对局记录自动生成',
      pages: [
        {
          key: 'result',
          label: null,
          blocks: [
            {
              kind: 'hero',
              headline: [{ kind: 'text', text: '冠军' }],
              tone: 'highlight',
              stamps: [
                { seat: 0, tone: 'highlight', title: names[0], caption: '房主', note: null },
              ],
              byline: '1 枚罚签 · 越少越靠前，同数并列',
            },
            { kind: 'section', title: '每个人的身份' },
            {
              kind: 'roster',
              columns: 1,
              rows: [
                ['房主', 'highlight', '第 1 名 · 提问 1 · 猜错 0 · 共 1 枚罚签', 'neutral'],
                ['小明', 'neutral', '第 2 名 · 提问 3 · 猜错 0 · 共 3 枚罚签', 'neutral'],
                ['小林', 'neutral', '未上榜 · 退出 · 提问 0 · 猜错 0 · 共 0 枚罚签', 'muted'],
                ['小雨', 'neutral', '第 2 名 · 提问 2 · 猜错 1 · 共 3 枚罚签', 'neutral'],
              ].map(([name, seatTone, status, statusTone], seat) => ({
                seat,
                seatTone,
                name,
                role: names[seat],
                status,
                statusTone,
                isOut: false,
              })),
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
    expect(document.pages[0]?.blocks[0]).toMatchObject({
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
    expect(statusesOf(state)[0]).toBe('第 1 名 · 提问 0 · 猜错 0 · 共 0 枚罚签');
    expect(documentOf(state).pages[0]?.blocks[0]).toMatchObject({
      byline: '0 枚罚签 · 越少越靠前，同数并列',
    });
  });

  it('keeps what a removed seat had already paid, and the place of one removed after solving', () => {
    const asked = answerForeheadTestAsk(playing(2), true);
    const withoutThird = removeForeheadTestSeat(asked, 2);
    const solved = playForeheadTestMove(withoutThird, 'solve');
    const state = endForeheadTestGame(removeForeheadTestSeat(solved, 3));
    const statuses = statusesOf(state);
    expect(statuses[2]).toBe('未上榜 · 退出 · 提问 1 · 猜错 0 · 共 1 枚罚签');
    expect(statuses[3]).toBe('第 1 名 · 提问 1 · 猜错 0 · 共 1 枚罚签');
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
