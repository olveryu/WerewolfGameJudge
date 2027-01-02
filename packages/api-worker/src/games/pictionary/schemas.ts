/** Strict external schemas for the Pictionary Worker module. */

import type {
  PictionaryConfig,
  PictionaryEffect,
  PictionaryInternalCommand,
  PictionaryPublicCommand,
} from '@game-judge/game-engine/games/pictionary/public';
import {
  isValidPictionaryText,
  PICTIONARY_CONFIG_SCHEMA,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_MAX_BYTES,
  PICTIONARY_DRAWING_WIDTH,
  pictionaryCompletionPayloadSchema,
} from '@game-judge/game-engine/games/pictionary/public';
import { MAX_REPLAY_BYTES } from '@game-judge/game-engine/platform/drawing/replay';
import { z } from 'zod';

import { gameCompletionPayloadSchema } from '../../features/account/settleGameRewards';
import { relayDealPayload, relayWordCommands } from '../../platform/gameModules/relayWords';
import { definePublicCommandOptions } from '../../platform/room/commandOptions';
import { ROOM_PUBLIC_COMMAND_SCHEMAS } from '../../platform/room/commandSchemas';
import { configSchemaToZod } from '../../platform/room/configSchemaZod';

const pictionaryConfigSchema: z.ZodType<PictionaryConfig> =
  configSchemaToZod(PICTIONARY_CONFIG_SCHEMA);

export const pictionaryCreateConfigSchema: z.ZodType<PictionaryConfig> = pictionaryConfigSchema;

const taskIdentityShape = {
  roundId: z.string().min(1),
  stepIndex: z.int().nonnegative(),
  chainId: z.string().min(1),
};
const phaseIdentityShape = {
  roundId: z.string().min(1).nullable(),
  phaseRevision: z.int().nonnegative(),
};

const publicCommandOptions = definePublicCommandOptions<PictionaryPublicCommand>()([
  ...ROOM_PUBLIC_COMMAND_SCHEMAS,
  z.strictObject({
    type: z.literal('pictionary.task.ready'),
    roundId: z.string().min(1),
    stepIndex: z.int().nonnegative(),
    ready: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('pictionary.task.skip'),
    roundId: z.string().min(1),
    stepIndex: z.int().nonnegative(),
    seat: z.int().nonnegative(),
  }),
  z.strictObject({ type: z.literal('pictionary.config.update'), config: pictionaryConfigSchema }),
  z.strictObject({ type: z.literal('pictionary.game.begin') }),
  z.strictObject({ type: z.literal('pictionary.task.empty.submit'), ...taskIdentityShape }),
  z.strictObject({
    type: z.literal('pictionary.text.submit'),
    ...taskIdentityShape,
    text: z.string().refine(isValidPictionaryText),
  }),
  z.strictObject({ type: z.literal('pictionary.drawing.reserve'), ...taskIdentityShape }),
  z.strictObject({ type: z.literal('pictionary.phase.retrySettle'), ...phaseIdentityShape }),
  z.strictObject({ type: z.literal('pictionary.gallery.pause'), ...phaseIdentityShape }),
  z.strictObject({ type: z.literal('pictionary.gallery.resume'), ...phaseIdentityShape }),
  z.strictObject({ type: z.literal('pictionary.gallery.advance'), ...phaseIdentityShape }),
  z.strictObject({ type: z.literal('pictionary.gallery.rewind'), ...phaseIdentityShape }),
  z.strictObject({ type: z.literal('pictionary.gallery.finish'), ...phaseIdentityShape }),
  z.strictObject({ type: z.literal('pictionary.game.restart'), ...phaseIdentityShape }),
]);

export const pictionaryPublicCommandSchema: z.ZodType<PictionaryPublicCommand> =
  z.discriminatedUnion('type', publicCommandOptions);

const pictionaryMediaSchema = z.strictObject({
  objectKey: z.string().min(1),
  contentType: z.literal('image/png'),
  width: z.literal(PICTIONARY_DRAWING_WIDTH),
  height: z.literal(PICTIONARY_DRAWING_HEIGHT),
  byteLength: z.int().positive().max(PICTIONARY_DRAWING_MAX_BYTES),
  sha256: z.string().min(1),
  replay: z
    .strictObject({
      objectKey: z.string().min(1),
      byteLength: z.int().positive().max(MAX_REPLAY_BYTES),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      durationMs: z.int().min(2000).max(8000),
    })
    .nullable(),
});

export const pictionaryInternalCommandSchema: z.ZodType<PictionaryInternalCommand> =
  z.discriminatedUnion('type', [
    ...relayWordCommands('pictionary'),
    z.strictObject({
      type: z.literal('pictionary.drawing.commit'),
      submissionId: z.string().min(1),
      media: pictionaryMediaSchema,
    }),
    z.strictObject({ type: z.literal('pictionary.phase.settleExpired') }),
  ]);

const pictionaryGameCompletedEffectSchema = z.strictObject({
  type: z.literal('pictionary.game.completed'),
  payload: z.union([gameCompletionPayloadSchema, pictionaryCompletionPayloadSchema]),
});

const pictionarySettleDueEffectSchema = z.strictObject({
  type: z.literal('pictionary.settle.due'),
  payload: z.strictObject({
    roundId: z.string().min(1),
    phaseRevision: z.int().nonnegative(),
    stepIndex: z.int().nonnegative(),
    deadlineAt: z.int().nonnegative(),
  }),
});

export const pictionaryEffectSchema: z.ZodType<PictionaryEffect> = z.union([
  z.strictObject({ type: z.literal('pictionary.words.deal'), payload: relayDealPayload }),
  pictionaryGameCompletedEffectSchema,
  pictionarySettleDueEffectSchema,
]);
