/**
 * 猜猜我是谁本局复盘文档：一页——冠军结论，再按座位号列出每席身份、结果和费用。
 * 事实全部取自终局快照；题目对话从不记录，逐次猜牌和手动排除不进终局快照，都不出现在复盘里。
 */

import type { ForeheadView } from '@game-judge/game-engine/games/forehead/public';
import { FOREHEAD_GAME_TYPE } from '@game-judge/game-engine/games/forehead/public';

import { REVIEW_GENERATED_FOOTER } from '@/features/room/review/reviewCopy';
import type { ReviewRosterRow, RoomReviewDocument } from '@/features/room/review/types';
import {
  describeForeheadCost,
  type ForeheadResultSeat,
  toForeheadResultModel,
} from '@/games/forehead/model/foreheadResult';
import { nameForeheadThemes } from '@/games/forehead/model/themes';

function toRosterRow(seat: ForeheadResultSeat): ReviewRosterRow {
  const { row, displayName, cardName, penalty } = seat;
  const place = row.rank === null ? `未上榜 · ${seat.unrankedReason}` : `第 ${row.rank} 名`;
  return {
    seat: row.seat,
    seatTone: row.rank === 1 ? 'highlight' : 'neutral',
    name: displayName,
    role: cardName,
    status: `${place} · ${describeForeheadCost(row)} · 共 ${penalty} 🍅`,
    statusTone: row.rank === null ? 'muted' : 'neutral',
    isOut: false,
  };
}

/** Builds the review of one ended Forehead game; a game that has not ended is a construction error. */
export function toForeheadReviewDocument(input: {
  readonly state: ForeheadView;
  readonly roomCode: string;
}): RoomReviewDocument {
  const { state, roomCode } = input;
  if (state.phase.kind !== 'ended') {
    throw new Error(`[FAIL-FAST] Forehead review built in phase ${state.phase.kind}`);
  }
  const result = toForeheadResultModel(state.phase.result);
  const [champion] = result.champions;
  if (champion === undefined) throw new Error('[FAIL-FAST] Forehead review without a champion');
  return {
    roundKey: `game-${state.gameSequence}`,
    kicker: `🍅 第 ${state.gameSequence} 局 · ${nameForeheadThemes(state.phase.result.themes)}`,
    fileStem: `${FOREHEAD_GAME_TYPE}-${roomCode}-${state.gameSequence}`,
    footer: REVIEW_GENERATED_FOOTER,
    pages: [
      {
        key: 'result',
        label: null,
        blocks: [
          {
            kind: 'hero',
            headline: [
              {
                kind: 'text',
                text: `${result.champions.map((seat) => seat.displayName).join('、')} ${
                  result.champions.length > 1 ? '并列第一' : '夺冠'
                }`,
              },
            ],
            tone: 'highlight',
            stamps: result.champions.map((seat) => ({
              seat: seat.row.seat,
              tone: 'highlight',
              title: seat.cardName,
              caption: seat.displayName,
              note: null,
            })),
            byline: result.isTest
              ? `${champion.penalty} 🍅 · 测试局，不计战绩和奖励`
              : `${champion.penalty} 🍅 · 越少越靠前，同数并列`,
          },
          { kind: 'section', title: '每个人的身份' },
          { kind: 'roster', columns: 1, rows: result.seats.map(toRosterRow) },
        ],
      },
    ],
  };
}
