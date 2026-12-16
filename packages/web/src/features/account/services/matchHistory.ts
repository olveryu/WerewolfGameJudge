import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import * as z from 'zod/mini';

import { apiClient } from '@/platform/http/client';

const id = z.string().check(z.minLength(1));
const count = z.int().check(z.nonnegative());
const match = {
  matchId: id,
  completedAt: count.check(z.maximum(8640000000000000)),
  practice: z.boolean(),
};
const seat = {
  seat: count,
  role: z.nullable(id),
  team: z.nullable(id),
  outcome: z.nullable(z.enum(['win', 'loss', 'draw'])),
  score: z.nullable(z.number()),
  details: z.nullable(z.record(id, z.number())),
};
const page = z.strictObject({
  items: z.array(z.strictObject({ ...match, ...seat, playerCount: count.check(z.positive()) })),
  nextCursor: z.nullable(id),
});
const detail = z.strictObject({
  ...match,
  roomCode: id,
  players: z
    .array(
      z.strictObject({
        ...seat,
        displayName: z.nullable(z.string()),
        avatarUrl: z.nullable(z.string()),
        isTarget: z.boolean(),
        isSelf: z.boolean(),
      }),
    )
    .check(
      z.refine(
        (players) =>
          players.filter((player) => player.isTarget).length === 1 &&
          players.filter((player) => player.isSelf).length <= 1 &&
          new Set(players.map((player) => player.seat)).size === players.length,
      ),
    ),
});

function historyPath(gameType: GameType, userId: string) {
  return `/api/games/${gameType}/users/${encodeURIComponent(userId)}/history`;
}

export function fetchMatchHistory(
  gameType: GameType,
  userId: string,
  cursor: string | null,
  signal: AbortSignal,
) {
  const query = cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`;
  return apiClient.json({
    method: 'GET',
    path: historyPath(gameType, userId) + query,
    auth: 'required',
    idempotent: true,
    signal,
    decode: (value) => page.parse(value),
  });
}

export function fetchMatchDetail(
  gameType: GameType,
  userId: string,
  matchId: string,
  signal: AbortSignal,
) {
  return apiClient.json({
    method: 'GET',
    path: `${historyPath(gameType, userId)}/${encodeURIComponent(matchId)}`,
    auth: 'required',
    idempotent: true,
    signal,
    decode: (value) => detail.check(z.refine((match) => match.matchId === matchId)).parse(value),
  });
}
