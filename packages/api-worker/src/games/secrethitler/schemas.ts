/** Strict external schemas for the Secrethitler Worker module boundary. */

import {
  SECRETHITLER_CONFIG_SCHEMA,
  SECRETHITLER_NIGHT_STEP_IDS,
  type SecrethitlerConfig,
  type SecrethitlerInternalCommand,
  type SecrethitlerPublicCommand,
} from '@game-judge/game-engine/games/secrethitler/public';
import { z } from 'zod';

import { definePublicCommandOptions } from '../../platform/room/commandOptions';
import { ROOM_PUBLIC_COMMAND_SCHEMAS } from '../../platform/room/commandSchemas';
import { configSchemaToZod } from '../../platform/room/configSchemaZod';

const secrethitlerConfigSchema: z.ZodType<SecrethitlerConfig> = configSchemaToZod(
  SECRETHITLER_CONFIG_SCHEMA,
);

export const secrethitlerCreateConfigSchema: z.ZodType<SecrethitlerConfig> =
  secrethitlerConfigSchema;

const secrethitlerPublicCommandOptions = definePublicCommandOptions<SecrethitlerPublicCommand>()([
  ...ROOM_PUBLIC_COMMAND_SCHEMAS,
  z.strictObject({
    type: z.literal('secrethitler.config.update'),
    config: secrethitlerConfigSchema,
  }),
  z.strictObject({
    type: z.literal('secrethitler.roles.assign'),
    gameSequence: z.int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('secrethitler.game.begin'),
    gameSequence: z.int().nonnegative(),
  }),
  z.strictObject({ type: z.literal('secrethitler.phase.retrySettle') }),
  z.strictObject({
    type: z.literal('secrethitler.game.restart'),
    gameSequence: z.number().int().nonnegative(),
    wasEnded: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('secrethitler.bots.markAllBotsViewed'),
    gameSequence: z.int().nonnegative(),
  }),
  z.strictObject({ type: z.literal('secrethitler.bots.markAllBotsGroupConfirmed') }),
  z.strictObject({
    type: z.literal('secrethitler.role.viewed'),
    gameSequence: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('secrethitler.audio.ack'),
    audioBatchId: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('secrethitler.step.submit'),
    gameSequence: z.number().int().nonnegative(),
    submission: z.strictObject({
      stepId: z
        .string()
        .refine((value): boolean => SECRETHITLER_NIGHT_STEP_IDS.some((step) => step === value)),
      serial: z.number().int().nonnegative(),
      actionKey: z.string().min(1).max(128),
      seats: z.array(z.number().int().nonnegative()).readonly().optional(),
      cardIndex: z.number().int().nonnegative().optional(),
    }),
  }),
  z.strictObject({
    type: z.literal('secrethitler.government.preselect'),
    actionId: z.string().min(1).max(128),
    chancellorSeatId: z.number().int().min(0).max(9),
  }),
  z.strictObject({
    type: z.literal('secrethitler.government.nominate'),
    actionId: z.string().min(1).max(128),
    chancellorSeatId: z.number().int().min(0).max(9),
  }),
  z.strictObject({
    type: z.literal('secrethitler.government.castVote'),
    actionId: z.string().min(1).max(128),
    vote: z.enum(['ja', 'nein']),
  }),
  z.strictObject({
    type: z.literal('secrethitler.policy.presidentDiscard'),
    actionId: z.string().min(1).max(128),
    policy: z.enum(['liberal', 'fascist']),
  }),
  z.discriminatedUnion('action', [
    z.strictObject({
      type: z.literal('secrethitler.policy.chancellorResolve'),
      actionId: z.string().min(1).max(128),
      action: z.literal('enact'),
      policy: z.enum(['liberal', 'fascist']),
    }),
    z.strictObject({
      type: z.literal('secrethitler.policy.chancellorResolve'),
      actionId: z.string().min(1).max(128),
      action: z.literal('veto'),
    }),
  ]),
  z.strictObject({
    type: z.literal('secrethitler.policy.vetoRespond'),
    actionId: z.string().min(1).max(128),
    approve: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('secrethitler.action.investigate'),
    actionId: z.string().min(1).max(128),
    targetSeatId: z.number().int().min(0).max(9),
  }),
  z.strictObject({
    type: z.literal('secrethitler.action.acknowledgeInvestigation'),
    actionId: z.string().min(1).max(128),
  }),
  z.strictObject({
    type: z.literal('secrethitler.action.specialElection'),
    actionId: z.string().min(1).max(128),
    targetSeatId: z.number().int().min(0).max(9),
  }),
  z.strictObject({
    type: z.literal('secrethitler.action.execute'),
    actionId: z.string().min(1).max(128),
    targetSeatId: z.number().int().min(0).max(9),
  }),
  z.strictObject({
    type: z.literal('secrethitler.action.acknowledgePolicyPeek'),
    actionId: z.string().min(1).max(128),
  }),
]);

export const secrethitlerPublicCommandSchema: z.ZodType<SecrethitlerPublicCommand> =
  z.discriminatedUnion('type', secrethitlerPublicCommandOptions);

export const secrethitlerInternalCommandSchema: z.ZodType<SecrethitlerInternalCommand> =
  z.strictObject({ type: z.literal('secrethitler.phase.settleExpired') });
