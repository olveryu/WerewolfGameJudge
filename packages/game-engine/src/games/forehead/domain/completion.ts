/** Turns a finished game into the one settlement fact the Worker writes history and rewards from. */

import { buildGameCompletionPayloadV2 } from '../../../platform/engine/completionEffect';
import { FOREHEAD_MIN_PLAYERS, type ForeheadResult } from '../state/types';
import type { ForeheadEffect } from './decision';
import { getForeheadPenalty, getForeheadSeatStatus } from './progress';
import { isForeheadCountedRow } from './result';

const flag = (condition: boolean) => (condition ? (1 as const) : (0 as const));

export function getForeheadCompletionRoundId(gameSequence: number): string {
  return `forehead:game:${gameSequence}`;
}

/**
 * Every human seat enters the match history; only a seat with an accepted guess counts for its
 * player's statistics and rewards. A game with a test seat settles nothing.
 */
export function buildForeheadCompletion(
  result: ForeheadResult,
  gameSequence: number,
): ForeheadEffect | null {
  const humans = result.rows.flatMap((row) =>
    row.userId === null ? [] : [{ ...row, userId: row.userId }],
  );
  const payload = buildGameCompletionPayloadV2({
    roundId: getForeheadCompletionRoundId(gameSequence),
    completedAt: result.endedAt,
    humans,
    playerCount: result.rows.length,
    minimumHumanPlayers: FOREHEAD_MIN_PLAYERS,
    includeSeat: isForeheadCountedRow,
    stats: humans.map((row) => ({
      userId: row.userId,
      gamesPlayed: 1 as const,
      solved: flag(row.solvedLap !== null),
      wins: flag(row.rank === 1),
      asks: row.askCount,
      mistakes: row.wrongCount,
    })),
    result: (_fact, row) => {
      const status = getForeheadSeatStatus(row);
      return {
        role: row.cardId,
        outcome: row.rank === null ? null : row.rank === 1 ? 'win' : 'loss',
        details: {
          penalty: getForeheadPenalty(row.askCount, row.wrongCount),
          ...(row.rank === null ? {} : { rank: row.rank }),
          ...(status === 'surrendered' ? { surrendered: 1 } : {}),
          ...(status === 'exited' ? { exited: 1 } : {}),
        },
      };
    },
  });
  return payload === null ? null : { type: 'forehead.game.completed', payload };
}
