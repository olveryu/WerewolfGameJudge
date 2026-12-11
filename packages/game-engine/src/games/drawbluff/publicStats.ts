import { z } from 'zod';

import {
  type GameCompletionPayloadV2,
  gameCompletionPayloadV2Schema,
  type GameCompletionStatsFact,
} from '../../platform/engine/completionEffect';

const count = z.int().nonnegative();
const countFields = {
  gamesPlayed: count,
  correctGuesses: count,
  votesCast: count,
  fooledPlayers: count,
  drawingGuesses: count,
  flowersReceived: count,
  eggsReceived: count,
  tomatoesReceived: count,
};

export interface DrawbluffPublicStats {
  readonly gameType: 'drawbluff';
  readonly gamesPlayed: number;
  readonly correctGuesses: number;
  readonly votesCast: number;
  readonly fooledPlayers: number;
  readonly drawingGuesses: number;
  readonly flowersReceived: number;
  readonly eggsReceived: number;
  readonly tomatoesReceived: number;
}

/** Decode the exact public shape, rejecting missing and invalid counts. */
export function parseDrawbluffPublicStats(value: unknown): DrawbluffPublicStats {
  return z
    .strictObject({
      gameType: z.literal('drawbluff'),
      ...countFields,
    })
    .refine((stats) => stats.correctGuesses <= stats.votesCast, '猜对次数不能超过投票次数')
    .parse(value);
}

export interface DrawbluffCompletionStatsFact extends GameCompletionStatsFact {
  readonly gamesPlayed: 1;
  readonly correctGuesses: number;
  readonly votesCast: number;
  readonly fooledPlayers: number;
  readonly drawingGuesses: number;
  readonly flowersReceived: number;
  readonly eggsReceived: number;
  readonly tomatoesReceived: number;
}

export const drawbluffCompletionPayloadSchema = gameCompletionPayloadV2Schema(
  z
    .strictObject({ userId: z.string().min(1), ...countFields, gamesPlayed: z.literal(1) })
    .refine((stats) => stats.correctGuesses <= stats.votesCast, '猜对次数不能超过投票次数'),
);

export type DrawbluffCompletionPayload = GameCompletionPayloadV2<DrawbluffCompletionStatsFact>;
