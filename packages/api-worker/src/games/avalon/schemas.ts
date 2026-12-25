/** Strict external schemas for the Avalon (阿瓦隆) Worker module boundary. */

import type {
  AvalonConfig,
  AvalonInternalCommand,
  AvalonPublicCommand,
} from '@game-judge/game-engine/games/avalon/public';
import {
  AVALON_CONFIG_SCHEMA,
  AVALON_NIGHT_STEPS,
} from '@game-judge/game-engine/games/avalon/public';
import { z } from 'zod';

import { definePublicCommandOptions } from '../../platform/room/commandOptions';
import { ROOM_PUBLIC_COMMAND_SCHEMAS } from '../../platform/room/commandSchemas';
import { configSchemaToZod } from '../../platform/room/configSchemaZod';

/** Lobby config rules (board by player count, vote mode, veto limit) live in AVALON_CONFIG_SCHEMA. */
const avalonConfigSchema: z.ZodType<AvalonConfig> = configSchemaToZod(AVALON_CONFIG_SCHEMA);

export const avalonCreateConfigSchema: z.ZodType<AvalonConfig> = avalonConfigSchema;

const avalonPublicCommandOptions = definePublicCommandOptions<AvalonPublicCommand>()([
  ...ROOM_PUBLIC_COMMAND_SCHEMAS,
  z.strictObject({ type: z.literal('avalon.config.update'), config: avalonConfigSchema }),
  z.strictObject({ type: z.literal('avalon.roles.assign'), gameSequence: z.int().nonnegative() }),
  z.strictObject({ type: z.literal('avalon.game.begin'), gameSequence: z.int().nonnegative() }),
  z.strictObject({
    type: z.literal('avalon.game.restart'),
    gameSequence: z.number().int().nonnegative(),
    wasEnded: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('avalon.step.submit'),
    gameSequence: z.number().int().nonnegative(),
    submission: z.strictObject({
      stepId: z
        .string()
        .refine((value): boolean => AVALON_NIGHT_STEPS.some((step) => step === value)),
      serial: z.number().int().nonnegative(),
      actionKey: z.string().min(1).max(128),
      seats: z.array(z.number().int().nonnegative()).readonly().optional(),
      cardIndex: z.number().int().nonnegative().optional(),
    }),
  }),
  z.strictObject({
    type: z.literal('avalon.role.viewed'),
    gameSequence: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('avalon.bots.markAllBotsViewed'),
    gameSequence: z.int().nonnegative(),
  }),
  z.strictObject({ type: z.literal('avalon.bots.markAllBotsGroupConfirmed') }),
  z.strictObject({
    type: z.literal('avalon.audio.ack'),
    audioBatchId: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('avalon.team.preselect'),
    actionId: z.string().min(1).max(128),
    seats: z.array(z.number().int().nonnegative()).readonly(),
  }),
  z.strictObject({
    type: z.literal('avalon.team.propose'),
    actionId: z.string().min(1).max(128),
    seats: z.array(z.number().int().nonnegative()).readonly(),
  }),
  z.strictObject({
    type: z.literal('avalon.team.vote'),
    actionId: z.string().min(1).max(128),
    vote: z.enum(['approve', 'reject']),
  }),
  z.strictObject({
    type: z.literal('avalon.quest.play'),
    actionId: z.string().min(1).max(128),
    play: z.enum(['success', 'fail']),
  }),
  z.strictObject({ type: z.literal('avalon.phase.retrySettle') }),
  z.strictObject({
    type: z.literal('avalon.lady.check'),
    actionId: z.string().min(1).max(128),
    seat: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('avalon.lady.acknowledge'),
    actionId: z.string().min(1).max(128),
  }),
  z.strictObject({
    type: z.literal('avalon.assassin.accuse'),
    actionId: z.string().min(1).max(128),
    seat: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('avalon.assassin.earlyStrike'),
    actionId: z.string().min(1).max(128),
    seat: z.number().int().nonnegative(),
  }),
]);

export const avalonPublicCommandSchema: z.ZodType<AvalonPublicCommand> = z.discriminatedUnion(
  'type',
  avalonPublicCommandOptions,
);

/**
 * Worker-originated commands: dispatched only by the settle effect
 * handler as the system actor when a scheduled countdown effect is due.
 */
export const avalonInternalCommandSchema: z.ZodType<AvalonInternalCommand> = z.discriminatedUnion(
  'type',
  [z.strictObject({ type: z.literal('avalon.phase.settleExpired') })],
);
