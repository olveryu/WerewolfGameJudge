/**
 * 猜猜我是谁本局复盘文档：一页——冠军结论，再按座位号列出每席身份、结果和费用。
 * 事实全部取自终局快照；题目对话从不记录，逐次猜牌和手动排除不进终局快照，都不出现在复盘里。
 */

import type { ForeheadView } from '@game-judge/game-engine/games/forehead/public';
import { FOREHEAD_GAME_TYPE } from '@game-judge/game-engine/games/forehead/public';

import { reviewSettings } from '@/features/room/review/reviewConfiguration';
import type { ReviewRosterRow, RoomReviewDocument } from '@/features/room/review/types';
import {
  describeForeheadCost,
  foreheadRankingRow,
  type ForeheadResultSeat,
  frozenAvatar,
  toForeheadResultModel,
} from '@/games/forehead/model/foreheadResult';
import { nameForeheadThemes } from '@/games/forehead/model/themes';

import { createForeheadSummarySettings } from '../room/foreheadRoomAdapter';

function toRosterRow(seat: ForeheadResultSeat): ReviewRosterRow {
  const { row, displayName, cardName, penalty } = seat;
  if (!seat.unrankedReason) throw new Error('[FAIL-FAST] Missing reason for unranked player');
  return {
    seat: row.seat,
    seatTone: 'neutral',
    avatar: frozenAvatar(row),
    name: displayName,
    role: cardName,
    status: seat.unrankedReason,
    statusTone: 'out',
    detail: `${describeForeheadCost(row)} · 共 ${penalty} 枚罚签`,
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
    kicker: `第 ${state.gameSequence} 局 · ${nameForeheadThemes(state.phase.result.themes)}`,
    fileStem: `${FOREHEAD_GAME_TYPE}-${roomCode}-${state.gameSequence}`,
    pages: [
      {
        key: 'result',
        label: null,
        blocks: [
          { kind: 'section', title: '本局配置' },
          reviewSettings(
            createForeheadSummarySettings({ ...state.config, themes: state.phase.result.themes }),
          ),
          {
            kind: 'hero',
            headline: [
              {
                kind: 'text',
                text:
                  result.champions.length > 1 ? `${result.champions.length} 人并列第一` : '冠军',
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
              ? `${champion.penalty} 枚罚签 · 测试局，不计战绩和奖励`
              : `${champion.penalty} 枚罚签 · 越少越靠前，同数并列`,
          },
          { kind: 'ranking', variant: 'standings', rows: result.ranked.map(foreheadRankingRow) },
          ...(result.unranked.length
            ? ([
                { kind: 'section', title: '未上榜' },
                { kind: 'roster', columns: 1, rows: result.unranked.map(toRosterRow) },
              ] as const)
            : []),
        ],
      },
    ],
  };
}
