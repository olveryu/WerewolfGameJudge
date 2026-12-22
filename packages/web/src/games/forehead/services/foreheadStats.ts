import { parseForeheadPublicStats } from '@game-judge/game-engine/games/forehead/public';
import { queryOptions } from '@tanstack/react-query';

import { fetchMatchHistory } from '@/features/account/services/matchHistory';
import { publicGameStatsOptions } from '@/games/model/publicGameStats';

export const foreheadPublicStatsOptions = (userId: string) =>
  publicGameStatsOptions('forehead', userId, parseForeheadPublicStats);

/**
 * Whether the signed-in player's game that ended at `endedAt` is written yet. The Worker writes a
 * game's history and its statistics in one batch, so the game in the player's own history means
 * the statistics include it. The key extends the statistics key: the settlement notice, which
 * refreshes the statistics, refreshes this too.
 */
export const foreheadSettlementOptions = (userId: string, endedAt: number | null) =>
  queryOptions({
    queryKey: [...foreheadPublicStatsOptions(userId).queryKey, 'settlement', endedAt] as const,
    queryFn: async ({ signal }) => {
      const { items } = await fetchMatchHistory('forehead', userId, null, signal);
      return items.some((item) => item.completedAt === endedAt);
    },
    enabled: endedAt !== null,
    staleTime: 0,
    retry: false,
  });
