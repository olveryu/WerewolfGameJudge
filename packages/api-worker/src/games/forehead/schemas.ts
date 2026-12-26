/** Strict external schemas for the Forehead Worker module boundary. */

import {
  FOREHEAD_CONFIG_SCHEMA,
  FOREHEAD_MAX_PLAYERS,
  type ForeheadConfig,
  type ForeheadInternalCommand,
  type ForeheadPublicCommand,
  foreheadThemesSchema,
} from '@game-judge/game-engine/games/forehead/public';
import { z } from 'zod';

import { definePublicCommandOptions } from '../../platform/room/commandOptions';
import { ROOM_PUBLIC_COMMAND_SCHEMAS } from '../../platform/room/commandSchemas';
import { configSchemaToZod } from '../../platform/room/configSchemaZod';

const foreheadConfigSchema: z.ZodType<ForeheadConfig> = configSchemaToZod(FOREHEAD_CONFIG_SCHEMA);

export const foreheadCreateConfigSchema: z.ZodType<ForeheadConfig> = foreheadConfigSchema;

const seatSchema = z
  .int()
  .min(0)
  .max(FOREHEAD_MAX_PLAYERS - 1);
/** The game and phase a command was meant for. */
const lobbyScope = {
  gameSequence: z.int().nonnegative(),
  expectedPhase: z.literal('lobby'),
};
const startedGameScope = {
  gameSequence: z.int().positive(),
  expectedPhase: z.enum(['playing', 'ended']),
};
/** The exact turn a command was meant for. */
const turnScope = {
  gameSequence: z.int().positive(),
  turnSequence: z.int().positive(),
  seat: seatSchema,
};

const foreheadPublicCommandOptions = definePublicCommandOptions<ForeheadPublicCommand>()([
  ...ROOM_PUBLIC_COMMAND_SCHEMAS,
  z.strictObject({
    type: z.literal('forehead.config.update'),
    ...lobbyScope,
    config: foreheadConfigSchema,
  }),
  z.strictObject({
    type: z.literal('forehead.game.begin'),
    ...lobbyScope,
    themes: foreheadThemesSchema,
  }),
  z.strictObject({
    type: z.literal('forehead.turn.guess'),
    ...turnScope,
    cardId: z.string().min(1).max(8),
  }),
  z.strictObject({ type: z.literal('forehead.turn.pass'), ...turnScope }),
  z.strictObject({ type: z.literal('forehead.turn.skip'), ...turnScope }),
  z.strictObject({
    type: z.literal('forehead.player.surrender'),
    gameSequence: z.int().positive(),
    expectedPhase: z.literal('playing'),
    seat: seatSchema,
  }),
  z.strictObject({
    type: z.literal('forehead.player.remove'),
    ...startedGameScope,
    seat: seatSchema,
    expectedUserId: z.string().min(1).nullable(),
  }),
  z.strictObject({ type: z.literal('forehead.game.restart'), ...startedGameScope }),
]);

export const foreheadPublicCommandSchema: z.ZodType<ForeheadPublicCommand> = z.discriminatedUnion(
  'type',
  foreheadPublicCommandOptions,
);

/** The game has no worker-originated commands. */
export const foreheadInternalCommandSchema: z.ZodType<ForeheadInternalCommand> = z.never();
