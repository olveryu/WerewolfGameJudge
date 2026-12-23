/** Forehead statistics contracts: one settlement fact per eligible player, cumulative totals. */

import { z } from 'zod';

import {
  type GameCompletionPayloadV2,
  gameCompletionPayloadV2Schema,
  type GameCompletionStatsFact,
} from '../../platform/engine/completionEffect';

/** Cumulative totals over a player's eligible completed games. */
export interface ForeheadPublicStats {
  readonly gameType: 'forehead';
  readonly gamesPlayed: number;
  readonly solved: number;
  readonly wins: number;
  readonly asks: number;
  readonly mistakes: number;
}

/** Decode the exact public shape, rejecting missing and invalid counts. */
export function parseForeheadPublicStats(value: unknown): ForeheadPublicStats {
  return z
    .strictObject({
      gameType: z.literal('forehead'),
      gamesPlayed: z.int().nonnegative(),
      solved: z.int().nonnegative(),
      wins: z.int().nonnegative(),
      asks: z.int().nonnegative(),
      mistakes: z.int().nonnegative(),
    })
    .refine(
      (stats) => stats.wins <= stats.solved && stats.solved <= stats.gamesPlayed,
      'Wins cannot exceed solved games, nor solved games completed games',
    )
    .parse(value);
}

export interface ForeheadCompletionStatsFact extends GameCompletionStatsFact {
  readonly gamesPlayed: 1;
  readonly solved: 0 | 1;
  readonly wins: 0 | 1;
  readonly asks: number;
  readonly mistakes: number;
}

const flagSchema = z.union([z.literal(0), z.literal(1)]);

/** One fact per eligible human, in seat order: the seat solved or had a guess rejected. */
export const foreheadCompletionPayloadSchema = gameCompletionPayloadV2Schema(
  z
    .strictObject({
      userId: z.string().min(1),
      gamesPlayed: z.literal(1),
      solved: flagSchema,
      wins: flagSchema,
      asks: z.int().nonnegative(),
      mistakes: z.int().nonnegative(),
    })
    .refine((fact) => fact.wins <= fact.solved, 'A winner must have solved')
    .refine((fact) => fact.solved === 1 || fact.mistakes > 0, 'An eligible player has guessed'),
);

export type ForeheadCompletionPayload = GameCompletionPayloadV2<ForeheadCompletionStatsFact>;
