/** Structural schemas of the game's own data, shared by the state codec and the view codec. */

import { z } from 'zod';

import { parseRoomSeatProfile } from '../../../platform/room/roster';
import { FOREHEAD_THEMES, isForeheadThemeSet } from '../domain/cards';
import {
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_MAX_PLAYERS,
  FOREHEAD_MIN_PLAYERS,
  FOREHEAD_TURN_STEPS,
} from './types';

const seatSchema = z
  .int()
  .min(0)
  .max(FOREHEAD_MAX_PLAYERS - 1);
const cardIdSchema = z.string().min(1);
/** The packs a game was dealt from: at least one, none twice, in pack order. */
export const foreheadThemesSchema = z
  .array(z.enum(FOREHEAD_THEMES))
  .min(1)
  .refine(isForeheadThemeSet, 'Packs must be distinct and in pack order');
const profileSchema = z
  .unknown()
  .transform((value) => (value === null ? null : parseRoomSeatProfile(value, 'profile')));
const progressShape = {
  askCount: z.int().nonnegative(),
  solvedLap: z.int().positive().nullable(),
  isRemoved: z.boolean(),
};

export const foreheadMatchSchema = z.strictObject({
  themes: foreheadThemesSchema,
  startedAt: z.int().nonnegative(),
  players: z
    .array(
      z.strictObject({
        seat: seatSchema,
        userId: z.string().min(1).nullable(),
        profile: profileSchema,
        answerId: cardIdSchema,
        candidateIds: z.array(cardIdSchema).length(FOREHEAD_CANDIDATE_COUNT),
        wrongIds: z.array(cardIdSchema).max(FOREHEAD_CANDIDATE_COUNT),
        // A shielded test seat chooses among one card more.
        excludedIds: z.array(cardIdSchema).max(FOREHEAD_CANDIDATE_COUNT + 1),
        ...progressShape,
      }),
    )
    .min(FOREHEAD_MIN_PLAYERS)
    .max(FOREHEAD_MAX_PLAYERS),
  order: z.array(seatSchema).min(FOREHEAD_MIN_PLAYERS).max(FOREHEAD_MAX_PLAYERS),
  cursor: z.int().nonnegative(),
  lap: z.int().positive(),
  turnSequence: z.int().positive(),
  step: z.enum(FOREHEAD_TURN_STEPS),
});

export const foreheadResultSchema = z.strictObject({
  themes: foreheadThemesSchema,
  startedAt: z.int().nonnegative(),
  endedAt: z.int().nonnegative(),
  rows: z
    .array(
      z.strictObject({
        seat: seatSchema,
        userId: z.string().min(1).nullable(),
        profile: profileSchema,
        cardId: cardIdSchema,
        askCount: progressShape.askCount,
        wrongCount: z.int().min(0).max(FOREHEAD_CANDIDATE_COUNT),
        solvedLap: progressShape.solvedLap,
        isRemoved: progressShape.isRemoved,
        rank: z.int().positive().nullable(),
      }),
    )
    .min(FOREHEAD_MIN_PLAYERS)
    .max(FOREHEAD_MAX_PLAYERS),
});
