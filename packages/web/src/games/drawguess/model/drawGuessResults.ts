/**
 * 你画我猜的结果呈现：房间内榜单与本局复盘共用的得分文案、机器人标注与全员猜中清零说明。
 * 竞赛排名由共享 `rankByScore` 给出。
 */

import type { DrawGuessTurnRecord } from '@game-judge/game-engine/games/drawguess/public';

import type { DrawingPerson, DrawingResult } from '@/features/drawing/model/drawingResult';

/** 机器人席位在榜单上的标注。 */
export const DRAWGUESS_BOT_TAG = '机器人';

export function drawGuessResult(
  turn: Pick<
    DrawGuessTurnRecord,
    'word' | 'guessedSeats' | 'roundScores' | 'drawerSeat' | 'drawerZeroed'
  >,
  person: (seat: number) => DrawingPerson,
): DrawingResult {
  return {
    kind: 'order',
    word: turn.word,
    artistPoints: turn.roundScores[turn.drawerSeat] ?? 0,
    zeroed: turn.drawerZeroed ? `${turn.guessedSeats.length} 人全猜中 · 画手本轮得分清零` : null,
    correct: turn.guessedSeats.map((seat) => {
      const points = turn.roundScores[seat];
      if (points === undefined)
        throw new Error(`[FAIL-FAST] DrawGuess guesser ${seat} has no score`);
      return { ...person(seat), points };
    }),
  };
}
