import {
  type DrawbluffCompletionPayload,
  type DrawbluffPublicStats,
  parseDrawbluffPublicStats,
} from '@game-judge/game-engine/games/drawbluff/public';
import { getTableName } from 'drizzle-orm';

import type { Env } from '../../env';
import { countGameStats, readCountGameStats } from '../../features/account/gameStats';
import { drawbluffUserStats } from './dbSchema';

const table = getTableName(drawbluffUserStats);

const columns = {
  gamesPlayed: 'games_played',
  correctGuesses: 'correct_guesses',
  votesCast: 'votes_cast',
  fooledPlayers: 'fooled_players',
  drawingGuesses: 'drawing_guesses',
  flowersReceived: 'flowers_received',
  eggsReceived: 'eggs_received',
  tomatoesReceived: 'tomatoes_received',
} as const;

export const drawbluffStatsSettlement = (facts: DrawbluffCompletionPayload['stats']) =>
  countGameStats(facts, table, (fact) => ({
    games_played: fact.gamesPlayed,
    correct_guesses: fact.correctGuesses,
    votes_cast: fact.votesCast,
    fooled_players: fact.fooledPlayers,
    drawing_guesses: fact.drawingGuesses,
    flowers_received: fact.flowersReceived,
    eggs_received: fact.eggsReceived,
    tomatoes_received: fact.tomatoesReceived,
  }));

export async function getDrawbluffPublicUserStats(
  userId: string,
  bindings: Env,
): Promise<DrawbluffPublicStats> {
  return parseDrawbluffPublicStats({
    gameType: 'drawbluff',
    ...(await readCountGameStats(bindings.DB, userId, table, columns)),
  });
}
