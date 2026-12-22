import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

import { apiClient } from '@/platform/http/client';

export interface GameStatsRound {
  readonly roomId: string;
  readonly roundId: string;
}

export function publicGameStatsOptions<TGameType extends GameType, TStats>(
  gameType: TGameType,
  userId: string,
  decode: (value: unknown) => TStats,
  settlement?: { readonly round: GameStatsRound | null },
) {
  const round = settlement?.round ?? null;
  const key = ['games', gameType, 'users', userId, 'stats'] as const;
  const path = `/api/games/${gameType}/users/${encodeURIComponent(userId)}/stats`;
  return queryOptions({
    queryKey:
      settlement === undefined
        ? key
        : ([...key, 'settlement', round?.roomId, round?.roundId] as const),
    queryFn: ({ signal }) =>
      apiClient.json({
        method: 'GET',
        path:
          round === null
            ? path
            : `${path}?${new URLSearchParams({ roomId: round.roomId, roundId: round.roundId })}`,
        auth: 'required',
        idempotent: true,
        signal,
        decode,
      }),
    staleTime: 0,
  });
}

const statsWithSettlementSchema = z.strictObject({
  stats: z.unknown(),
  settlement: z.enum(['pending', 'settled']).nullable(),
});

/** A round's status comes from the same stats response, keyed beneath the inbox's stats prefix. */
export function publicGameStatsWithSettlementOptions<TStats>(
  gameType: GameType,
  userId: string,
  decode: (value: unknown) => TStats,
  round: GameStatsRound | null,
) {
  return publicGameStatsOptions(
    gameType,
    userId,
    (value) => {
      if (round === null) return { stats: decode(value), isSyncing: false };
      const { stats, settlement } = statsWithSettlementSchema.parse(value);
      return { stats: decode(stats), isSyncing: settlement === 'pending' };
    },
    { round },
  );
}
