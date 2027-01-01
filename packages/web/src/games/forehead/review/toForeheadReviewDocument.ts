import {
  FOREHEAD_GAME_TYPE,
  type ForeheadView,
} from '@game-judge/game-engine/games/forehead/public';

import type { RoomReviewDocument } from '@/features/room/review/types';
import { foreheadRanking, toForeheadResultModel } from '@/games/forehead/model/foreheadResult';
import { nameForeheadThemes } from '@/games/forehead/model/themes';

/** Review the frozen seats, never the live roster or the private guessing history. */
export function toForeheadReviewDocument(input: {
  readonly state: ForeheadView;
  readonly roomCode: string;
}): RoomReviewDocument {
  const { state, roomCode } = input;
  if (state.phase.kind !== 'ended') {
    throw new Error(`[FAIL-FAST] Forehead review built in phase ${state.phase.kind}`);
  }
  const result = toForeheadResultModel(state.phase.result);
  return {
    presentation: 'journal',
    roundKey: `game-${state.gameSequence}`,
    kicker: `第 ${state.gameSequence} 局 · ${nameForeheadThemes(state.phase.result.themes)}`,
    fileStem: `${FOREHEAD_GAME_TYPE}-${roomCode}-${state.gameSequence}`,
    pages: [
      {
        key: 'result',
        label: null,
        blocks: [
          {
            kind: 'cardRanking',
            rows: foreheadRanking(result),
            note: result.isTest ? '测试局，不计战绩和奖励' : '罚签越少越靠前，同数并列',
          },
        ],
      },
    ],
  };
}
