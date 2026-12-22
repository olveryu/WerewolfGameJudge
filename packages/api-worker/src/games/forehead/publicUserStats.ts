import {
  type ForeheadCompletionPayload,
  type ForeheadPublicStats,
  parseForeheadPublicStats,
} from '@game-judge/game-engine/games/forehead/public';
import { getTableName } from 'drizzle-orm';

import type { Env } from '../../env';
import { countGameStats, readCountGameStats } from '../../features/account/gameStats';
import { foreheadUserStats } from './dbSchema';

const table = getTableName(foreheadUserStats);

export const foreheadStatsSettlement = (facts: ForeheadCompletionPayload['stats']) =>
  countGameStats(facts, table, (fact) => ({
    games_played: fact.gamesPlayed,
    solved: fact.solved,
    wins: fact.wins,
    asks: fact.asks,
    mistakes: fact.mistakes,
  }));

export async function getForeheadPublicUserStats(
  userId: string,
  bindings: Env,
): Promise<ForeheadPublicStats> {
  return parseForeheadPublicStats({
    gameType: 'forehead',
    ...(await readCountGameStats(bindings.DB, userId, table, {
      gamesPlayed: 'games_played',
      solved: 'solved',
      wins: 'wins',
      asks: 'asks',
      mistakes: 'mistakes',
    })),
  });
}
